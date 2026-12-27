import React from 'react';
import { Dices, Eye, EyeOff, Image, ImageOff, Link, Map as MapIcon, Mountain, RotateCw, Square, Type, UserMinus, UserPlus, Volume2, VolumeX } from 'lucide-react';
import { Button } from '../../ui/primitives/Button';
import { confirmAction } from '../../ui/confirmDialog';
import { useOnlineSession, usePresentedSceneSummary } from '../gm-ui/useOnlineState';
import type { PlayerLine } from '../gmSessionTypes';
import type { SessionPlayer } from '../GmSession';
import { copyJoinLink } from '../ui/copyJoinLink';
import { CURTAIN_DOWN_LABEL, MUSIC_OFF_LABEL, MUSIC_ON_LABEL, SHOW_HANDOUT_LABEL, PERSON_HIDE_LABEL, PERSON_LABEL, PERSON_OUT_LABEL, PERSON_TELL_LABEL, SHOW_LAST_ROLL_LABEL, SHOW_PICTURE_LABEL, START_SESSION_LABEL, STOP_HANDOUT_LABEL, STOP_PICTURE_LABEL, STOP_SESSION_LABEL, STOP_TITLE_CARD_LABEL, TITLE_CARD_LABEL } from '../ui/onlineCopy';
import { PaneFrame, type PaneState } from './paneFrame';
import type { PlayersViewEnv } from './playersViewEnv';

/** How often the players' lines and the last roll are read again. */
const LOOK_EVERY_MS = 2_500;
const NOT_READY = 'Atlas VTT is not running yet.';
const IDLE_HELP = 'No online session is running. Start one to see here what your players would see. Nobody can join until you send them the link.';
const SILENT_HELP = 'The player page did not answer. Look at your internet connection; right after an update the new page can also take a few minutes to be online.';
const CURTAIN_UP_LABEL = 'Show the map to players again';

const WAYS: Record<string, string> = { direct: 'direct', relay: 'over your relay', second: 'second way in', here: 'this pane' };

/** "direct, 42 ms, hears the music": how a player is reached. */
export function lineText(player: SessionPlayer, line: PlayerLine | undefined, hears = false): string {
  if (player.status === 'gone') return 'away';
  const parts = [line?.way ? WAYS[line.way] : null, line?.delay !== null && line?.delay !== undefined ? `${line.delay} ms` : null, hears ? 'hears the music' : null].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'connected';
}

/** Renders again every `ms` while the pane is open. */
function useTick(ms: number): void {
  const [, tick] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    const timer = window.setInterval(tick, ms);
    return () => window.clearInterval(timer);
  }, [ms]);
}

export interface PlayersViewProps {
  env: PlayersViewEnv | null;
  /** Counts the pane's moves to another window: each empties the frame, so the page is loaded again. */
  moves: number;
}

export function PlayersView({ env, moves }: PlayersViewProps): React.ReactElement {
  const session = useOnlineSession();
  if (!env) return <div className="atlas-connect-view"><p className="atlas-connect-view__help">{NOT_READY}</p></div>;
  if (session.status === 'hosting') return <Running env={env} moves={moves} key={session.peerId} />;
  return (
    <div className="atlas-connect-view">
      <div className="atlas-connect-view__start">
        <p className="atlas-connect-view__help">{IDLE_HELP}</p>
        {session.status === 'error' && session.error && <p className="atlas-connect-view__error" role="alert">{session.error}</p>}
        <Button variant="cta" disabled={session.status === 'starting'} onClick={() => { void env.service.start(); }}>
          {session.status === 'starting' ? 'Starting…' : START_SESSION_LABEL}
        </Button>
      </div>
    </div>
  );
}

function Running({ env, moves }: PlayersViewProps & { env: PlayersViewEnv }): React.ReactElement {
  const { players } = useOnlineSession();
  const [as, setAs] = React.useState<string | null>(null);
  const [state, setState] = React.useState<PaneState>('loading');
  const host = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef<PaneFrame | null>(null);
  const here = players.filter((player) => player.status !== 'pending');
  // A player who was removed is nobody to look as any more.
  const seen = here.some((player) => player.playerId === as) ? as : null;
  React.useEffect(() => {
    if (!host.current) return undefined;
    const made = new PaneFrame(host.current, { pageUrl: env.pageUrl(), watch: (link, who) => env.service.watch(link, who), onState: setState });
    frame.current = made;
    return () => {
      frame.current = null;
      made.dispose();
    };
  }, [env, moves]);
  React.useEffect(() => { frame.current?.lookAs(seen); }, [seen, env, moves]);
  return (
    <div className="atlas-connect-view">
      <Bar env={env} here={here} as={seen} onAs={setAs} />
      <Waiting env={env} players={players} />
      <div className="atlas-connect-view__stage">
        <div className="atlas-connect-view__page" ref={host} />
        {state === 'silent' && (
          <div className="atlas-connect-view__silent" role="alert">
            <p className="atlas-connect-view__help">{SILENT_HELP}</p>
            <Button onClick={() => frame.current?.load()}><RotateCw /> Try again</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Who wants in: answered here, without going to look for the notice. */
function Waiting({ env, players }: { env: PlayersViewEnv; players: readonly SessionPlayer[] }): React.ReactElement | null {
  const waiting = players.filter((player) => player.status === 'pending');
  if (waiting.length === 0) return null;
  return (
    <ul className="atlas-connect-view__waiting" aria-label="Waiting to join">
      {waiting.map((player) => (
        <li key={player.playerId}>
          <span>{player.name} wants to join</span>
          <Button size="sm" variant="cta" onClick={() => env.service.allow(player.playerId)}>Allow</Button>
          <Button size="sm" onClick={() => env.service.deny(player.playerId)}>Deny</Button>
        </li>
      ))}
    </ul>
  );
}

interface BarProps { env: PlayersViewEnv; here: readonly SessionPlayer[]; as: string | null; onAs: (playerId: string | null) => void }

function Bar({ env, here, as, onAs }: BarProps): React.ReactElement {
  useTick(LOOK_EVERY_MS);
  const { joinUrl } = useOnlineSession();
  const [listed, setListed] = React.useState(false);
  const connected = here.filter((player) => player.status === 'admitted').length;
  const curtain = React.useSyncExternalStore((changed) => env.curtain.subscribe(changed), () => env.curtain.down());
  const handout = React.useSyncExternalStore((changed) => env.handouts.subscribe(changed), () => env.handouts.current());
  const picture = React.useSyncExternalStore((changed) => env.stage.subscribe(changed), () => env.stage.picture());
  const cards = React.useSyncExternalStore((changed) => env.stage.subscribe(changed), () => env.stage.cards());
  const music = React.useSyncExternalStore((changed) => env.music.subscribe(changed), () => env.music.on());
  const lines = env.service.lines();
  return (
    <>
      <div className="atlas-connect-view__bar" role="toolbar" aria-label="Online session">
        <button type="button" className="atlas-connect-view__count clickable-icon" aria-expanded={listed} aria-label="How your players are connected" onClick={() => setListed(!listed)}>
          <span className="atlas-connect-panel__dot" aria-hidden="true" />
          {connected === 1 ? '1 player' : `${connected} players`}
        </button>
        <select className="dropdown atlas-connect-view__as" aria-label="Look as" value={as ?? ''} onChange={(event) => onAs(event.currentTarget.value || null)}>
          <option value="">As any player</option>
          {here.map((player) => <option key={player.playerId} value={player.playerId}>As {player.name}</option>)}
        </select>
        <ShowMyMap env={env} />
        <span className="atlas-connect-view__space" />
        <IconButton label={curtain ? CURTAIN_UP_LABEL : CURTAIN_DOWN_LABEL} on={curtain} disabled={curtain && !env.curtain.ownDown} onClick={() => env.curtain.setOwn(!env.curtain.ownDown)}><EyeOff /></IconButton>
        {picture
          ? <IconButton label={STOP_PICTURE_LABEL} on onClick={() => env.stage.showPicture(null)}><MapIcon /></IconButton>
          : <IconButton label={SHOW_PICTURE_LABEL} onClick={() => env.pickPicture()}><Mountain /></IconButton>}
        {picture && <IconButton label={PERSON_LABEL} onClick={() => env.pickPerson()}><UserPlus /></IconButton>}
        {cards
          ? <IconButton label={STOP_TITLE_CARD_LABEL} on onClick={() => env.stage.endCards()}><Type /></IconButton>
          : <IconButton label={TITLE_CARD_LABEL} onClick={() => env.writeTitleCard()}><Type /></IconButton>}
        {handout
          ? <IconButton label={STOP_HANDOUT_LABEL} on onClick={() => env.handouts.show(null)}><ImageOff /></IconButton>
          : <IconButton label={SHOW_HANDOUT_LABEL} onClick={() => env.pickHandout()}><Image /></IconButton>}
        <IconButton label={music ? MUSIC_OFF_LABEL : MUSIC_ON_LABEL} on={!music} onClick={() => env.music.set(!music)}>{music ? <Volume2 /> : <VolumeX />}</IconButton>
        <IconButton label={SHOW_LAST_ROLL_LABEL} disabled={!env.service.hasPrivateRoll()} onClick={() => { env.service.showRoll(); }}><Dices /></IconButton>
        <IconButton label="Copy link" disabled={!joinUrl} onClick={() => { if (joinUrl) copyJoinLink(joinUrl); }}><Link /></IconButton>
        <IconButton label={STOP_SESSION_LABEL} onClick={() => { void stopAsked(env, connected); }}><Square /></IconButton>
      </div>
      <People stage={env.stage} />
      {listed && (
        <ul className="atlas-connect-view__lines" aria-label="Players">
          {here.length === 0 && <li>Nobody has joined yet.</li>}
          {here.map((player) => <li key={player.playerId}><span>{player.name}</span><span className="atlas-connect-view__line">{lineText(player, lines[player.playerId], env.service.hearsMusic(player.playerId))}</span></li>)}
        </ul>
      )}
    </>
  );
}

/** Whoever the GM stood in the scene picture: their name told or hidden, and out again with a click. */
function People({ stage }: { stage: PlayersViewEnv['stage'] }): React.ReactElement | null {
  const people = React.useSyncExternalStore((changed) => stage.subscribe(changed), () => stage.people());
  if (people.length === 0) return null;
  return (
    <ul className="atlas-connect-view__people" aria-label="In the scene">
      {people.map(({ id, name, known }) => (
        <li key={id}>
          <span className={known ? '' : 'is-unknown'}>{name || '???'}</span>
          {name && <IconButton label={`${known ? PERSON_HIDE_LABEL : PERSON_TELL_LABEL}: ${name}`} on={!known} onClick={() => stage.tellName(id, !known)}>{known ? <Eye /> : <EyeOff />}</IconButton>}
          <IconButton label={`${PERSON_OUT_LABEL}: ${name || '???'}`} onClick={() => stage.removePerson(id)}><UserMinus /></IconButton>
        </li>
      ))}
    </ul>
  );
}

/** Only with players in it, ending a session is asked about: they would all need a new link. */
async function stopAsked(env: PlayersViewEnv, connected: number): Promise<void> {
  const sure = connected === 0 || await confirmAction({
    title: STOP_SESSION_LABEL, message: ['Your players are disconnected, and need a new link to come back.'], confirmLabel: 'Stop', destructive: true,
  });
  if (sure) env.service.stop();
}

interface IconButtonProps { label: string; on?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }

function IconButton({ label, on, disabled, onClick, children }: IconButtonProps): React.ReactElement {
  return (
    <button type="button" className={`clickable-icon${on ? ' is-active' : ''}`} aria-label={label} aria-pressed={on ?? false} disabled={disabled ?? false} onClick={onClick}>{children}</button>
  );
}

/** Offered while the GM's map is another one than the players': shows them the GM's. */
function ShowMyMap({ env }: { env: PlayersViewEnv }): React.ReactElement | null {
  usePresentedSceneSummary(env.summaries);
  const last = React.useRef<string | null>(null);
  const maps = env.views.list().filter((each) => each.kind === 'map');
  // With the pane itself in front no map is: the one the GM was on last counts.
  const view = env.views.active() ?? maps.find((each) => each.viewId === last.current) ?? maps[0] ?? null;
  React.useEffect(() => { last.current = view?.viewId ?? null; });
  const current = env.presentation.current();
  if (!view?.activeTabId || (current?.viewId === view.viewId && current.tabId === view.activeTabId)) return null;
  const name = view.tabs.find((tab) => tab.tabId === view.activeTabId)?.name ?? '';
  return (
    <Button size="sm" variant="cta" aria-label={`Show players the map you have open${name ? `: ${name}` : ''}`} onClick={() => { void env.presentation.present(view.viewId); }}>
      <Eye /> Show my map
    </Button>
  );
}
