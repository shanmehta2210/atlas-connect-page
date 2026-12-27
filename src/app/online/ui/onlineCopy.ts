/** The GM's online play copy, shared by the panel, the toolbar, the palette and the eye button. */
export const ONLINE_SESSION_LABEL = 'Online session';
export const START_SESSION_LABEL = 'Start online session';
/** Looks at everything a session needs, without starting one. */
export const CHECK_SESSION_LABEL = 'Check before a session';
export const STOP_SESSION_LABEL = 'Stop online session';
export const CURTAIN_DOWN_LABEL = 'Hide the map from players';
export const SHOW_LAST_ROLL_LABEL = 'Show my last roll to players';
export const SHOW_HANDOUT_LABEL = 'Show image to players…';
export const STOP_HANDOUT_LABEL = 'Stop showing image to players';
export const SHOW_PICTURE_LABEL = 'Show a scene picture to players…';
export const STOP_PICTURE_LABEL = 'Take the scene picture away: back to the map';
export const MUSIC_OFF_LABEL = "Keep Atlas's music to myself";
export const MUSIC_ON_LABEL = "Let players hear Atlas's music";
export const ENTRANCE_LABEL = 'Boss entrance…';
export const TITLE_CARD_LABEL = 'Title card…';
export const STOP_TITLE_CARD_LABEL = 'Take the title card away';
export const PERSON_LABEL = 'Show someone from a picture in the scene…';
export const PERSON_IN_LABEL = 'Show in the scene';
export const PERSON_UNKNOWN_LABEL = 'Show in the scene as "???"';
export const PERSON_OUT_LABEL = 'Take out of the scene';
export const PERSON_TELL_LABEL = 'Tell players the name';
export const PERSON_HIDE_LABEL = 'Hide the name again';
/** What the GM picks weather by. */
export const WEATHER_NAMES = {
  snow: 'Snow', rain: 'Rain', embers: 'Embers', sand: 'Sand', clouds: 'Cloud shadows', mist: 'Mist',
  fireflies: 'Fireflies', leaves: 'Falling leaves', ash: 'Drifting ash', motes: 'Dust in the light',
} as const;
export const CLEAR_TEMPLATES_LABEL = "Clear players' templates";
export const PRESENT_LABEL = 'Present to players';
export const STOP_PRESENTING_LABEL = 'Stop presenting';
export const REMOVE_PLAYER_LABEL = 'Remove player';
export const ONLINE_SECTION_TITLE = 'Online play';
export const JOIN_SESSION_LABEL = 'Join online session…';
export const SHARED_WITH_ME_BUTTON = 'Shared with me…';
export const OBSIDIAN_PLAYER_LABEL = 'Joined from Obsidian';
export const KNOWN_PERSON_MARK = '(known)';
export const NEW_PERSON_MARK = '(new)';
/** `notMet`: the name is of someone you added by name, who has never joined (Link hands over what you prepared for them). */
export const sameNameWarning = (name: string, notMet = false): string => (notMet
  ? `${name} was added by name and has not joined yet`
  : `Someone named ${name} is already in your people list`);
/** A join under the name of a player in the session, from another client than theirs (`GmSession`'s `sameNameAs`). */
export const otherClientWarning = (name: string, connected: boolean): string => (connected
  ? `${name} is already connected from another browser or device. Allowing adds a second ${name}.`
  : `Not the browser or device ${name} used before. Allowing gives them ${name}'s place and tokens.`);
/** A join from a browser that was in the session under another name (`GmSession`'s `knownAs`). */
export const knownAsNote = (before: string): string => `The same browser joined as ${before} before.`;
export const linkToLabel =(name: string): string => `Link to ${name}`;
export const PEOPLE_LABEL = 'People';
