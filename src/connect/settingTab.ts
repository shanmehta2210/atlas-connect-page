import {
  Notice, PluginSettingTab, Setting, type App, type Plugin, type SettingDefinitionItem, type TextComponent, type ToggleComponent,
} from 'obsidian';
import { DEFAULT_ONLINE_SETTINGS, formatTurnServers, parseTurnServers, type OnlineSettings } from '../app/online/onlineSettings';
import { NEW_TABLE_KEY_LABEL, newTableKey } from './newTableKey';
import type { ConnectSettingsStore } from './settingsStore';
import { canOpenDoor, NO_PROGRAM_TEXT, tryDoor } from './door/openDoor';
import { checkRelay, relayAnswerText, relaysText } from './relayCheck';
import { CHECK_SESSION_LABEL } from '../app/online/ui/onlineCopy';
import { sessionCheck } from '../app/online/ui/sessionCheckSlot';
import { campaignsIn, LAST_CAMPAIGN, NO_CAMPAIGN } from './stockCampaign';

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Rows with several controls keep their text readable: the controls wrap below it (`settings-rows.scss`). */
const WRAP_CLASS = 'atlas-setting-wrap';
/** Controls too wide to sit beside the text take their own full-width row under it. */
const BELOW_CLASS = 'atlas-setting-wrap--below';

type Signaling = OnlineSettings['signaling'];

/** One settings row. `render` adds the controls (name and description are already set) and may return its cleanup. */
interface SettingRow {
  name: string;
  desc: string;
  /** Extra terms for Obsidian's settings search. */
  aliases?: string[];
  render: (setting: Setting) => void | (() => void);
}

/** Connect's settings: how online play finds players, and what notes and maps share. */
export class ConnectSettingTab extends PluginSettingTab {
  private cleanups: Array<() => void> = [];

  /**
   * `sharingNotice`: why notes and maps cannot be shared with the bound Atlas, or null when they can (or no Atlas is
   * bound). `replaceTableKey`: what the New table key button runs (`newTableKey`, which asks first).
   */
  constructor(
    app: App, plugin: Plugin, private readonly settings: ConnectSettingsStore, private readonly sharingNotice: () => string | null = () => null,
    private readonly replaceTableKey: () => void = () => { void newTableKey({ settings }); },
  ) {
    super(app, plugin);
  }

  /** Obsidian 1.13 and later draw (and search) the tab from these. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return this.rows().map((row) => ({
      name: row.name, desc: row.desc, ...(row.aliases ? { aliases: row.aliases } : {}), render: row.render,
    }));
  }

  /** The same rows, drawn by hand where Obsidian does not read the definitions (before 1.13). */
  display(): void {
    this.hide();
    this.containerEl.empty();
    for (const row of this.rows()) {
      const cleanup = row.render(new Setting(this.containerEl).setName(row.name).setDesc(row.desc));
      if (cleanup) this.cleanups.push(cleanup);
    }
  }

  hide(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  private rows(): SettingRow[] {
    const notice = this.sharingNotice();
    return [
      ...(sessionCheck.open ? [this.checkRow()] : []), this.signalingRow(), this.addressRow(), this.keyRow(), this.secondWayRow(), this.relayRow(), this.pageRow(), this.nameRow(), this.tableKeyRow(), this.campaignRow(), this.musicRow(),
      ...(notice ? [this.sharingRow(notice)] : []), this.propertiesRow(), this.imagesRow(), this.logRow(),
    ];
  }

  private checkRow(): SettingRow {
    return {
      name: CHECK_SESSION_LABEL,
      desc: 'Looks at the player page, your network and relay, the open map, the campaign and your heroes\u2019 sheets, and says what to do. Starts nothing.',
      aliases: ['test', 'ready'],
      render: (setting) => { setting.addButton((button) => button.setCta().setButtonText('Check').onClick(() => sessionCheck.open?.())); },
    };
  }

  private signaling(): Signaling {
    return this.settings.get().signaling;
  }

  private setSignaling(partial: Partial<Signaling>): void {
    this.settings.set({ signaling: { ...this.signaling(), ...partial } });
  }

  /** The own server's fields stay in place, shown disabled, while the PeerJS cloud is chosen. */
  private ownServerFields(setting: Setting, fields: Array<TextComponent | ToggleComponent>): () => void {
    const sync = (): void => {
      const off = this.signaling().mode !== 'custom';
      setting.settingEl.toggleClass('is-disabled', off);
      for (const field of fields) field.setDisabled(off);
    };
    sync();
    return this.settings.onChange(sync);
  }

  private signalingRow(): SettingRow {
    return {
      name: 'Signaling server',
      desc: 'Helps players find your session; no game data goes through it. The free PeerJS cloud works out of the box. Only used while a session is running.',
      aliases: ['peerjs', 'online', 'multiplayer', 'remote'],
      render: (setting) => {
        setting.addDropdown((dropdown) => dropdown
          .addOption('cloud', 'PeerJS cloud (free)')
          .addOption('custom', 'My own server')
          .setValue(this.signaling().mode)
          .onChange((value) => this.setSignaling({ mode: value === 'custom' ? 'custom' : 'cloud' })));
      },
    };
  }

  private addressRow(): SettingRow {
    return {
      name: 'Own server address',
      desc: 'Host, port and path of your peerjs-server, used when "My own server" is chosen.',
      render: (setting) => {
        const fields: TextComponent[] = [];
        const field = (label: string, build: (text: TextComponent) => TextComponent): void => {
          setting.addText((text) => {
            fields.push(build(text));
            text.inputEl.setAttribute('aria-label', label);
            if (label === 'Host') text.inputEl.addClass('atlas-setting-wrap__wide');
          });
        };
        setting.setClass(WRAP_CLASS).setClass(BELOW_CLASS);
        field('Host', (text) => text.setPlaceholder('peer.example.org').setValue(this.signaling().host)
          .onChange((value) => this.setSignaling({ host: value.trim() })));
        field('Port', (text) => text.setPlaceholder('443').setValue(String(this.signaling().port))
          .onChange((value) => {
            const number = Number(value);
            if (Number.isInteger(number) && number >= 1 && number <= 65535) this.setSignaling({ port: number });
          }));
        field('Path', (text) => text.setPlaceholder('/').setValue(this.signaling().path)
          .onChange((value) => this.setSignaling({ path: value.trim() || '/' })));
        return this.ownServerFields(setting, fields);
      },
    };
  }

  private keyRow(): SettingRow {
    return {
      name: 'Own server key and TLS',
      desc: 'The key your peerjs-server expects, and whether it uses TLS (https).',
      render: (setting) => {
        const fields: Array<TextComponent | ToggleComponent> = [];
        setting
          .setClass(WRAP_CLASS)
          .addText((text) => {
            fields.push(text
              .setPlaceholder(DEFAULT_ONLINE_SETTINGS.signaling.key)
              .setValue(this.signaling().key)
              .onChange((key) => this.setSignaling({ key: key.trim() || 'peerjs' })));
            text.inputEl.setAttribute('aria-label', 'Key');
          })
          .addToggle((toggle) => {
            fields.push(toggle.setValue(this.signaling().secure).onChange((secure) => this.setSignaling({ secure })));
            toggle.toggleEl.setAttribute('aria-label', 'Use TLS');
          });
        return this.ownServerFields(setting, fields);
      },
    };
  }

  private secondWayRow(): SettingRow {
    return {
      name: 'Second way in',
      desc: 'For players whose network blocks direct connections, without an account or a relay of your own. Each session then also opens a tunnel through Cloudflare, which the join link carries; players are let through it only when the direct way fails. What passes is sealed with a key only the link holds. Needs Cloudflare\'s free program "cloudflared" on this computer.',
      aliases: ['tunnel', 'cloudflare', 'cloudflared', 'firewall', 'blocked'],
      render: (setting) => {
        setting.addToggle((toggle) => {
          toggle.toggleEl.setAttribute('aria-label', 'Open a second way in');
          toggle.setValue(this.settings.get().secondWay).onChange((secondWay) => {
            this.settings.set({ secondWay });
            if (secondWay && !canOpenDoor()) new Notice(`${NO_PROGRAM_TEXT} Install it, then press Check.`, 15_000);
          });
        }).addButton((button) => button.setButtonText('Check').onClick(async () => {
          button.setDisabled(true).setButtonText('Checking…');
          const { works, text } = await tryDoor();
          button.setDisabled(false).setButtonText('Check');
          new Notice(works && !this.settings.get().secondWay ? `${text} Switch it on first.` : text, 20_000);
        }));
      },
    };
  }

  private relayRow(): SettingRow {
    return {
      name: 'Relay (TURN) servers',
      desc: 'For players whose network blocks direct connections. Paste the "ICE servers" your relay\'s page shows, or write one per line: turn:host:port username password. Players receive these in the join link, so use a login made for this. Kept on this device only, not in the vault.',
      aliases: ['turn', 'relay', 'nat', 'firewall'],
      render: (setting) => {
        setting.setClass(WRAP_CLASS).setClass(BELOW_CLASS).addTextArea((area) => {
          area
            .setPlaceholder(formatTurnServers([{ urls: 'turn:relay.example.org:3478', username: 'user', credential: 'password' }]))
            .setValue(formatTurnServers(this.settings.get().turnServers))
            .onChange((text) => this.settings.set({ turnServers: parseTurnServers(text) }));
          // Left with what was pasted into it, the field shows what was understood of it.
          area.inputEl.addEventListener('change', () => {
            const { turnServers } = this.settings.get();
            if (turnServers.length > 0) area.setValue(formatTurnServers(turnServers));
          });
        }).addButton((button) => button.setButtonText('Check').onClick(async () => {
          const { turnServers } = this.settings.get();
          if (turnServers.length === 0) {
            new Notice('There is no relay in this field yet.');
            return;
          }
          button.setDisabled(true).setButtonText('Checking…');
          const answers = await Promise.all(turnServers.map((server) => checkRelay(server)));
          button.setDisabled(false).setButtonText('Check');
          new Notice([...turnServers.map((server, index) => relayAnswerText(server, answers[index]!)), '', relaysText(answers)].join('\n'), 20_000);
        }));
      },
    };
  }

  private pageRow(): SettingRow {
    return {
      name: 'Player page',
      desc: 'The web page players open to join. Change it if you publish the page yourself.',
      render: (setting) => {
        setting.setClass(WRAP_CLASS).setClass(BELOW_CLASS).addText((text) => {
          text
            .setValue(this.settings.get().playerPageUrl)
            .onChange((url) => { if (isHttpUrl(url.trim())) this.settings.set({ playerPageUrl: url.trim() }); });
          // Once, when the field is left with a changed value, not on every keystroke.
          text.inputEl.addEventListener('change', () => {
            const url = text.inputEl.value.trim();
            if (url && !isHttpUrl(url)) new Notice("That isn't a web address; the player page was not changed.");
          });
        });
      },
    };
  }

  private nameRow(): SettingRow {
    return {
      name: 'Table name',
      desc: "What players see your table called, in their menu. Left empty it is your vault's name. A new name shows from the next session on.",
      aliases: ['name', 'title', 'vault', 'campaign'],
      render: (setting) => {
        setting.setClass(WRAP_CLASS).setClass(BELOW_CLASS).addText((text) => text
          .setPlaceholder(this.app.vault.getName())
          .setValue(this.settings.get().tableName)
          .onChange((tableName) => this.settings.set({ tableName: tableName.trim().slice(0, 60) })));
      },
    };
  }

  private tableKeyRow(): SettingRow {
    return {
      name: 'Table key',
      desc: 'Proves to players that a session is your table. It stays on this device. Make a new one if a copy may have reached someone else; every player must then be approved again.',
      aliases: ['key', 'table', 'security', 'privacy'],
      render: (setting) => {
        setting.addButton((button) => button
          .setButtonText(NEW_TABLE_KEY_LABEL)
          .onClick(() => this.replaceTableKey()));
      },
    };
  }

  private campaignRow(): SettingRow {
    return {
      name: 'Campaign to play',
      desc: "While you host, tokens marked as player characters keep their values (hit points, Hope) on every map. Make a campaign in Atlas's dashboard for this.",
      aliases: ['campaign', 'player characters', 'hit points', 'hope', 'stress', 'resources'],
      render: (setting) => {
        setting.addDropdown((dropdown) => {
          const chosen = (): string => this.settings.get().campaign;
          dropdown.addOption(LAST_CAMPAIGN, 'The last one played').addOption(NO_CAMPAIGN, 'None');
          if (chosen() === NO_CAMPAIGN) dropdown.setValue(NO_CAMPAIGN);
          dropdown.onChange((campaign) => this.settings.set({ campaign }));
          void campaignsIn(this.app).then((campaigns) => {
            for (const { id, name } of campaigns) dropdown.addOption(id, name);
            dropdown.setValue(chosen());
          });
        });
      },
    };
  }

  /** Shown while the bound Atlas cannot share: an older Atlas without `scenes` and `bundles`. */
  private sharingRow(notice: string): SettingRow {
    return { name: 'Sharing notes and maps', desc: notice, aliases: ['sharing', 'share', 'update'], render: () => undefined };
  }

  private musicRow(): SettingRow {
    return {
      name: "Players hear Atlas's music",
      desc: 'While you host, the music and ambience of your Atlas also play on the player page, mixed as you hear them. Atlas\'s master volume stays your own; each player sets theirs, or turns it off. About 43 MB an hour for each player who listens.',
      aliases: ['sound', 'music', 'ambience', 'audio', 'volume'],
      render: (setting) => {
        setting.addToggle((toggle) => toggle
          .setValue(this.settings.get().music)
          .onChange((music) => this.settings.set({ music })));
      },
    };
  }

  private propertiesRow(): SettingRow {
    return {
      name: 'Shared note properties',
      desc: 'Properties that notes you share keep, separated by commas. All other properties are removed before sending; atlas-share always is.',
      aliases: ['sharing', 'frontmatter', 'atlas-share'],
      render: (setting) => {
        setting.setClass(WRAP_CLASS).setClass(BELOW_CLASS).addText((text) => text
          .setPlaceholder('Tags, aliases')
          .setValue(this.settings.get().shareableProperties.join(', '))
          .onChange((value) => this.settings.set({
            shareableProperties: value.split(',').map((key) => key.trim()).filter((key) => key && key !== 'atlas-share'),
          })));
      },
    };
  }

  private imagesRow(): SettingRow {
    return {
      name: 'Keep online images on this device',
      desc: 'When you join a session from Atlas, keep its images outside your vault so the next session loads faster. Switching it off deletes them.',
      aliases: ['cache', 'images', 'join', 'online'],
      render: (setting) => {
        setting.addToggle((toggle) => toggle
          .setValue(this.settings.get().keepImages)
          .onChange((keepImages) => this.settings.set({ keepImages })));
      },
    };
  }

  private logRow(): SettingRow {
    return {
      name: 'Log online play events',
      desc: 'For troubleshooting: writes what Atlas sends to online players, and every change of the presented scene, to the developer console.',
      aliases: ['debug', 'diagnostics', 'console', 'online'],
      render: (setting) => {
        setting.addToggle((toggle) => toggle
          .setValue(this.settings.get().logEvents)
          .onChange((logEvents) => this.settings.set({ logEvents })));
      },
    };
  }
}
