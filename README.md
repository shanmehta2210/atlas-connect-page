# Connect for Atlas VTT, modified copy

Connect for Atlas VTT is a community extension. It is not made, endorsed or supported by Atlas VTT or Atlas Online.

**This is not the original.** It is a changed copy of [Connect for Atlas VTT](https://github.com/evolJoaoBento/atlas-vtt-connect) 0.15.0 (commit `9c4fcf2`) by evolJoaoBento, changed in December 2026 for one group's own games. Like the original it is licensed under the [GNU AGPL v3.0](LICENSE) and comes without any warranty. Please do not report problems with this copy to the original author.

- Branch `main`: the source with the changes. `npm ci`, then `npm run build` (the GM's plugin) and `npm run build:page` (the page players join from).
- Branch `gh-pages`: that page, built from `main`.

Left out of this copy: the pictures in `docs/media` and the GitHub workflows.

## What is changed

- **On a phone:** every button is in one row that scrolls sideways, what is used most first (hand, sheet, ruler, dice), and only the menu keeps its corner. The toolbar's menus stay inside the screen, and the line and the shape button no longer offer the same tools. An area marked with a finger stays until it is taken away.
- **Dice:** one tap rolls Hope and Fear in a Daggerheart game, with advantage or disadvantage; dice have the colours and names of their set. Players roll Hope and Fear while the GM's own dice stay as the collection has them. The GM's log names who rolled. A roll comes up on the screen of the player who made it and on the GM's; the other players find it in their log. A roll of the GM's that players are shown is thrown as dice on their pages too: all of them with Atlas's own switch "Show my rolls to players", or a single one with **Show players** on its card or the eye beside it in the Table log (or the command **Show my last roll to players**). A player's roll with Fear raises the GM's counter called "Fear" by one, to twelve at most; a reaction roll does not. A roll with disadvantage is thrown on the screen like any other.
- **Tokens as you dressed them:** with Atlas 0.25 or later, players see the ring each token wears (Atlas's own and those you added), its colour, its background, its art where you placed it, and the art that reaches over the ring. An animated ring or effect is shown as its still picture.
- **Fear and countdowns:** the counters, clocks and timers the GM shows to players are always on their screen, also while a sheet is open: a counter called "Fear" as twelve skulls lighting up (a wave runs along them once all twelve are lit), the others as wedges, a ring or a number. Only the GM changes them.
- **Doors:** players see doors and can open and close one while a token of theirs stands beside it. Locked doors stay shut, and a secret door is never told to a player.
- **Light:** light, darkness and torches look as they do in Atlas, and a moving light moves for players too. Rooms the party only remembers stay dim and half grey, and no lamp lights them.
- **Sheets:** Atlas's card keeps its columns in every browser, shows the hero's picture, leaves out what its template hides from players, and lays out tables with texts or buttons as one box a row; a roll made from it shows in front of the sheet. A page older than the GM's Connect still shows the sheet and rolls from it, and asks to be reloaded.
- **Playing from the sheet:** players tick the boxes and change the numbers of their own token (Hit Points, Stress, Hope), with − and + beside them, and the GM's Atlas has it at once. On a Daggerheart sheet, Experiences are switched on for the next roll and paid for, and abilities and weapons have buttons that take their cost, roll, and give what they bring; a limit such as "once per rest" lasts until the sheet shows the rest.
- **How a sheet looks:** values as hearts, diamonds and shields with − and + beside them, all of them and the traits near the top; tabs with icons in one row, which stay in reach while reading, as do the hero's name and values. **Take damage** says how many Hit Points an amount marks by the hero's thresholds, with and without an Armor Slot, and marks them.
- **What a hero owns:** a list of what they have on and what is in their pack, with **Equip**, **Unequip** and **Use**. Equipping moves the row in the hero's own note and changes Evasion, thresholds, Armor Score and traits by the difference; an armor keeps the slots marked on it. Taking a weapon in danger can mark a Stress. Something that is used up asks first, then rolls and applies what its words say, and one less is in the pack. It needs a template with a second table for what is carried (the same key with `_pack` behind it). A file `items.json` in the plugin's folder can say what things are by their names; none is included.
- **Numbers on the dice:** an ability that asks for a number ("choose a number between 1 and 12") has it picked on the sheet, and a roll that shows it offers what the ability gives. Read from an ability's own words in the same way: dice rolled again, damage dice that are rolled again or bring another one, dice rolled one after the other until one is lower, a die rolled after an attack, the Fear Die's number added to the next damage. The damage after a critical attack is a critical hit's. A Fear undone by rolling again goes back from the GM's counter.
- **Rests:** **Rest** on a Daggerheart sheet lets a player pick a short or a long rest and two downtime moves, and asks the GM (**Allow** / **Not now**). Once allowed, each move is a button: it rolls its 1d4 + tier or clears everything, for the hero, or only as a roll told to the table where it is done for an ally. Nothing happens by itself, and the GM is reminded of the Fear a rest brings.
- **Conditions:** the sheet shows the conditions the GM gave the hero's token, and says when full Stress makes them Vulnerable. A tap on one opens what it does, in the GM's own words: a note named `Conditions` anywhere in the vault, with a heading per condition. The GM reads them with the command **What conditions do** or from a token's own menu.
- **The table log:** what a player uses that no dice show (an ability, a potion, a rest) is written in the GM's Table log under their name.
- **Room for everything:** the sheet, the log and the menu stand beside each other and the map makes room; the buttons are at the bottom, and as tabs under an open panel on a phone. The connection only shows when something is wrong with it.
- **Locate token:** a button beside **Follow GM** and **Fit map** that goes to the player's own token and a little nearer; with several tokens, to the next one at each press.
- **Tokens from afar:** token pictures stay smooth when the map is zoomed out.
- **Colours:** seven themes for the page in its menu (light, dark, parchment, midnight, ember, grove, or the device's own).
- **Your dice:** each player picks colours for their Hope Die, their Fear Die and all others in the page's menu. The GM and the table see the Hope and Fear Dice in them.
- **Check before a session:** a button in the session window and the settings (and a command) that tries what a session needs: Atlas's version, the player page, the server that brings players in, the way through the network, the relay, the open map with its dice and Fear counter, the campaign and the heroes' sheets.
- **From map to map:** while hosting, one of Atlas's campaigns is played (setting "Campaign to play"), so tokens marked as player characters keep their values on every map.
- **Lines and texts on the map:** dashed and dotted lines, arrowheads, outlined and wrapped texts and Atlas's own fonts look as they do in Atlas. One that is only partly in view is sent, and the dark or the fog covers the rest of it, as in Atlas's own player window; one wholly out of view is never sent.
- **Coming back:** a page that is loaded again, as phones do with one left in the background, joins again by itself. a player who joins again from the same browser under the same name has their place back at once. Under another name the GM is asked first, as a name brings its heroes with it.
- **Scene pictures:** any picture of the vault laid over the players' map, for a scene played without one: it fills their screen, drifts slowly, shows the place's name as it comes up, and has the heroes' portraits with their bars along its foot. Sheets, dice, Fear and the log stay in reach.
- **Moods and weather of a scene:** a scene picture can start one of Atlas's moods and have weather over it, both remembered for that picture.
- **Who is in the scene:** a token's art and name over the heroes' row while a scene picture is up, several at once, as "???" until the GM tells players the name.
- **Title cards:** lines on black that come up one by one while the GM speaks, written beforehand if they like.
- **More weather:** fireflies, falling leaves, drifting ash and dust in the light, beside Atlas's own kinds.
- **Death moves:** as a Daggerheart hero's last Hit Point is marked, their player picks one of the three moves, and everyone sees how it goes: Risk It All rolls Hope and then Fear on every player's screen. Few words, no rules explained, and nothing is cleared for anyone.
- **Boss entrance:** in a token's right-click menu: their art, name and a line of your choice over every player's screen for a few seconds, when you say so, with a track of the mood you called Boss.
- **Music:** the music and ambience Atlas's Sound page plays, on every player's page too, in the mix the GM makes. Each player sets their own volume or turns it off.
- **Hits:** a token that loses hit points jolts and flushes for a moment on the players' screens, its portrait too; a hero does as their player marks a Hit Point on the sheet. It tells that a blow landed, never how hard.
- **The hero stays:** players keep their heroes' tokens on the map and their own hero's sheet, and can play from it, while the tokens are out of everyone's sight: down on a lit map, in the dark or under fog. The sheet stays with the map hidden too. A token the GM hides goes from the map and takes its sheet along, as before.
- **Players' view:** a pane in the GM's Obsidian (command **Players' view**, or the button in the session window) with the very page players have, as any player or as one of them, with their tokens and sheet. It only looks: players are not told of it, and nothing in it moves or rolls. A slim bar over it shows who is in and how each is connected (direct, over a relay or the second way in, and the delay), lets in who is waiting, shows players the map the GM has open, hides the map, shows an image or the last roll, keeps Atlas's music from players, copies the link and stops the session. It can stand beside the map or in a window of its own on another screen.
- **Second way in** (off unless switched on; needs Cloudflare's free program `cloudflared` on the GM's computer, no account): with each session a tunnel opens, and the join link carries its address and a key. A player whose network lets no direct connection through comes in by it on their own after four seconds, over ordinary web traffic; everyone else stays connected directly. What passes is sealed with the link's key, so Cloudflare cannot read it. It also lets players in while the server for joining is down.
- **When joining fails** the page looks at the player's own network and says what it finds: closed to direct connections, a new address for every connection, or open.
- **Relays:** **Relay (TURN) servers** in the settings takes a provider's text as it is copied, has a **Check** button that asks each relay for real, and keeps the logins on the device, out of the vault's files. A player whose connection fails is told why and what helps.
- **On the GM's own Wi-Fi, or the phone whose hotspot the GM uses:** a browser does not say where in the network its device is, and the GM's firewall drops what comes in unasked. The GM's computer now sends first, to the devices it has just heard from (Linux only).
- **Safety:** limits on what one player can send or ask for; sent notes and cards are cleaned more strictly (hidden code, marks, web addresses in styles); a session's questions always appear in the GM's main window. Details in [PRIVACY.md](PRIVACY.md).
- **Speed:** a changed sheet is drawn in about half a second instead of two, without Obsidian standing still.

The original README follows.

---

# Connect for Atlas VTT

**Compatible with Atlas VTT 0.15.0 to 0.25.0.** Needs Atlas VTT 0.15 or later. With Tabletop for Atlas VTT, it needs Tabletop 1.9.0 (the same fusion release).

**Atlas VTT 0.16's drawings and texts:** a drawing or text you hide from your players in Atlas is never sent to them (the scene, a cutscene, a split party, a shared map). Filled shapes (solid or soft, with their holes), lines of no width and stamps by any pin symbol, turned, reach players as Atlas draws them, dashed lines, arrowheads and a text's outline too.

Support for the original: [issues](https://github.com/evolJoaoBento/atlas-vtt-connect/issues).

Play [Atlas VTT](https://github.com/ByteMirror/atlas-vtt) maps online with your group. You host from Obsidian; players join from a web page or from their own Obsidian. No accounts, no server to run.

![A player joins and the GM's map opens for them](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/04-allow-player.gif)

It changes nothing in Atlas, and it is not Atlas Online: players connect through the servers listed under [Servers and privacy](#servers-and-privacy).

## Install

1. Obsidian 1.8.7 or newer, on desktop.
2. Settings → Community plugins → Browse: install and enable **Atlas VTT**, then **Connect for Atlas VTT**.

**Updating to 0.5.0:** the GM and every player in Obsidian should update together (Settings → Community plugins → Check for updates). The web join page updates by itself. Players on an older version still get a text sheet, without Atlas's card.

## Start a session (GM)

Open a map, click **Online session** in Atlas's toolbar, then **Start online session** and **Copy link**. Send the link to your players.

![Start a session and copy the link](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/02-start-session.gif)

When a player asks to join, a notice says so: **Allow** or **Deny**.

The panel lists who is connected. **×** sends a player out (they must be allowed again); **Stop online session** ends it for everyone.

![Remove a player and stop the session](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/06-session-panel.gif)

A player who reconnects from the same browser or Obsidian takes their old place without asking again. If someone joins with a name already in the session from another device, the request warns you.

## Join (players)

**From a browser:** open the link, type your name (tick **Remember this name** to skip it next time), click **Join** and wait for the GM.

**From Obsidian:** install Atlas VTT and Connect, run **Join online session…**, paste the link and click **Join**. The scene opens in its own tab. Keep Connect on the same version as your GM's.

![Join from Obsidian](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/05-join-obsidian.gif)

## What players see

Players see the scene you present, as Atlas's own player window shows it: hidden tokens, fog and line of sight stay hidden, and your map's look (rings, grid style, pin icons, numbered look-alike tokens) carries over.

**Present a scene:** click the eye on its scene tab; players' maps fade over to it.

![Present another scene](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/08-present-scene.gif)

**Hidden stays hidden:** hide a token and it is gone from players' maps.

![Hide a token](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/09-hide-token.gif)

**Dynamic lighting:** with Atlas's dynamic lighting experiment on, players see only what their tokens see, plus the places they explored.

The heroes are the exception: the tokens players control, and those Atlas knows as player characters, stay on their map wherever they are, drawn over the dark, so nobody loses their own when it goes down. Hide a hero's token and it is gone like any other.

**Token height and movement (Atlas 0.15):** players see each token's height, and on Tabletop's board it stands that high. Where your collection has movement steps, a player dragging one of the party's tokens reads the move against its speed, "20 / 30ft", in the colour of the step it lies in, as your Atlas reads it (its own speed, its statblock's or the collection's). Other tokens' speeds are never sent. The drag shows its distance only when your Atlas setting says so (always, only in a fight, never). What a token already moved this turn is not added yet.

**Tabletop's 3D board:** with the [Tabletop for Atlas](https://github.com/evolJoaoBento/atlas-vtt-tabletop) plugin, players in Obsidian can see the scene on its 3D board: walls, doors (hung as you turned them with Rotate 180° or Mirror), lights, props, your daylight tint, and the other scenes stacked with it (Tabletop's elevation layers: each floor with its walls, doors, lights and props, at its height and place). Players never get what is on a stacked scene (tokens, pins, notes, fog), and a stacked scene is not hidden by its own fog; the exception is the levels of a scene with Atlas levels below the one shown: through an opening in its floor, with dynamic lighting on, players see the level below only where Atlas shows it to them (its own sight, light and fog), with the tokens Atlas shows them there; **Show layers to Connect players** in Tabletop's settings turns it off. A scene's weather (Atlas 0.22: snow, rain, embers, sand, clouds, mist, with its wind and how much) falls on the players' 3D board too, and on their 2D map, only over the ground they see. Both plugins should be updated together.

### Health bars, per token

Resources a collection marks **visible to players** (its settings, Resources) show as bars and small wheels on tokens. To choose per token, right-click it → **Edit Token** → **Players see**. Each resource gets two choices, applied on **Save**:

- **This token**, or **Every *Cleric*** (every token with that statblock, on every map). The token's choice wins over its statblock's, which wins over the collection's.
- **Bar and numbers**, **Bar only**, **Number only** (the current value alone: 19, never 19 / 27) or **Hidden**.

**Bar only:** players see how full it is, not the numbers.

![Bar only](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/13-players-see-per-token.gif)

**Number only:** players read the current value under the token.

![Number only](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/14-number-only.gif)

Choices are kept with your vault, so you can set them while preparing. A token at 0 is greyed under a skull, and comes back when healed:

![Downed and healed](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/17-downed.gif)

### Whose turn

Right-click tokens → **Add to Initiative**, roll, and **Start combat** in Atlas's tracker. With the initiative list shown to players, they get the order at the right of their map, "Your turn is next" on the turn before theirs, and "Your turn" with a white ring when it comes. As in Atlas Online (0.18), players see art only: the list never shows initiative numbers, dealt cards or sides' rolls, which stay on your screen. Combatants you hide from players in the tracker are not sent, and the players you add in the collection's Party tab and enemies you add by name are listed (on the players' and the opponents' side). In a fight by sides not yet started, the sides are listed in the order you dragged them into in Atlas 0.19. With "Players move only on their turn" on, the hold lasts the whole fight, even with the tracker closed or the list hidden from players.

![Initiative, "Your turn is next" and "Your turn"](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/15-initiative.gif)

### Readable pins

Right-click a note pin → **Readable by players**. Players see it where they can see that spot, and clicking it opens the note in a side panel: the whole note, or only the heading the pin links, without frontmatter, your `%% %%` comments or embeds.

![Make a pin readable; the player reads its note](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/16-readable-pin.gif)

## Hand over tokens

Right-click a token → **Controlled by** → tick the player. They can drag it (yellow ring); moves snap to your grid, stop at walls on a lit scene, and are refused while you drag.

![Controlled by, then the player moves it](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/18-controlled-by.gif)

Players see the stat block of every token they control, with exact numbers, and roll from it; the roll is made by your Atlas and logged under their name. Mind that this includes a monster you hand to a player. In Obsidian they see Atlas's own card for the token, in their own theme; stat blocks made with Atlas templates show their template's fields, without the hidden ones.

Connect remembers who you gave each token to, by the player's name, and gives it back when they rejoin, in this session or a later one (only while exactly one player of that name is at the table). Untick them to make it forget.

**Player characters:** mark a token as a player character in Atlas, then give it with **Controlled by**. Connect gives that player the character on every scene, wherever it is placed.

## At the table (players)

<table>
<tr>
<td width="50%"><b>Move around.</b> Drag the map to pan, scroll to zoom; <b>Follow GM</b> goes back to the GM's view.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/21-pan-zoom-follow.gif" alt="Pan, zoom, Follow GM"></td>
<td width="50%"><b>Hover and select.</b> Hover a token for its conditions; click to select it and see its numbers. Escape lets go.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/22-select-hover.gif" alt="Hover and select a token"></td>
</tr>
<tr>
<td><b>Measure.</b> Line, cone or circle, in the GM's units, snapping to the grid. It stays two seconds.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/23-measure.gif" alt="Measure"></td>
<td><b>Templates.</b> Line, Circle/Sphere, Square/Cube or Cone, with its size. Tap yours to remove it. It is kept as one of Atlas's own areas on your GM's map (shaped and snapped as Atlas does: a square from the middle of its near side, a line one square wide), so it needs the GM's Atlas to be on that map.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/26-templates.gif" alt="Templates"></td>
</tr>
<tr>
<td><b>Laser.</b> Draw to point; everyone sees it, the GM too.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/24-laser.gif" alt="Laser"></td>
<td><b>Ping.</b> Tap the map: rings show there for everyone.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/25-ping.gif" alt="Ping"></td>
</tr>
<tr>
<td><b>Clear my templates</b> in the template menu removes yours (you have one template at a time: placing another takes its place).<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/27-clear-my-templates.gif" alt="Clear my templates"></td>
<td><b>GM side:</b> a player's template is an area on your Atlas map like your own (remove it there, or undo it); <b>Clear players' templates</b> (command palette) removes them all. Areas and rulers you keep in Atlas, and kept spells, show to your players too, unless you hide them.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/28-gm-erase-template.gif" alt="GM erases templates"></td>
</tr>
</table>

### Sheets and dice

<table>
<tr>
<td width="50%"><b>Your sheets.</b> The scroll icon opens your tokens' stat blocks; click a highlighted number to roll it on the GM's Atlas.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/29-sheet-roll.gif" alt="Roll from a sheet"></td>
<td width="50%"><b>Advantage.</b> Shift-click rolls with advantage, Alt-click with disadvantage, right-click offers both.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/30-advantage.gif" alt="Advantage"></td>
</tr>
<tr>
<td><b>Dice tray.</b> Pick dice and roll; the GM's Atlas throws them and everyone sees the result.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/31-dice-tray.gif" alt="Dice tray"></td>
<td><b>Roll cards and log.</b> <b>Details</b> shows the dice, a click dismisses the card; the dice icon opens every roll of the session.<br><img src="https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/32-roll-card-log.gif" alt="Roll card and dice log"></td>
</tr>
</table>

Connect follows Obsidian's light or dark theme:

![Light and dark](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/37-theme.gif)

## More for the GM

### Hide the map

While you host, run **Hide the map from players** to black out every player's screen (it toggles: run it again to show the map). Players get no map, tokens, fog, initiative or images while it is down, and the data is not sent at all. With Atlas 0.12 or later, Atlas's own **Hide the map** in the player window bar does the same for your online players too.

### Show an image

Run **Show image to players…** and pick an image. Players can zoom, pan, close and reopen it; **Stop showing image to players** takes it away.

![Show an image](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/33-show-image.gif)

### Show a scene without a map

Run **Show a scene picture to players…** (or press the mountain in the Players' view), pick any picture of your vault, and give the place a name if you like. It lies over the map you are showing, so nothing has to be set up: the heroes' tokens on that map become portraits under the picture (the tokens players control, and those Atlas knows as player characters), and each player's own portrait opens their sheet. Pick another picture to move on. **Take the scene picture away: back to the map**, or showing another map, ends it.

Players who joined from a tab inside Obsidian see the map instead of the picture.

**Its mood and weather:** the window that asks for the place's name also offers Atlas's moods and a weather. The mood starts as the picture comes up; the weather moves over the picture at the strength the slider says. Both are remembered for that picture.

**Who the heroes meet:** while a scene picture is up, right-click a token and choose **Show in the scene**: their art and name stand over the heroes' row on every player's screen until you take them out. **Show in the scene as "???"** keeps the name back, and **Tell players the name** gives it away later; until then it is not sent at all. **Show someone from a picture in the scene…** (a command, and a button in **Players' view**) does the same with any picture of the vault. Another scene picture starts with nobody in it.

### Title card

Run **Title card…** (or its button in **Players' view**) and write a few lines. Players' screens go black and the lines come up one after another; an empty line starts a new screen. The table comes back by itself after the last line, or stays black until you run **Take the title card away** if you tick **Stay on the last screen**. **Keep for later** saves a card you wrote before the session.

### Death moves

On a sheet with Hope, Fear and Hit Points, marking the last Hit Point darkens that player's page and holds out the three death moves by their names. The choice waits a moment, so a slip put right at once shows nothing, and **Not now** leaves it in the sheet's bar. What they pick is shown to every player with the hero's art. For **Risk It All** the Hope Die lies first, then the Fear Die, then one word: Hope, Fear or Critical Success. **Avoid Death** rolls the Hope Die alone and says nothing, and after **Blaze of Glory** all damage the hero rolls from the sheet is a critical hit's, until they have a Hit Point again. What the move means, and what is cleared, is the table's to say and the player's to mark. The roll brings nobody Hope or Fear, and it stands in the GM's Table log. Once the hero has a Hit Point again, the next last one asks anew.

### Boss entrance

While a session runs, right-click a token and choose **Boss entrance…**. Enter sends it: the players' screens go dark, the token's art comes up large with its name and, if you write one, a line under it. After six seconds the table is back; a tap ends it sooner for that player. It works on a hidden token too, so you can unhide it meanwhile. The token's name and art are shown even where players see neither on the map, and while the map is hidden.

**With music:** name one of Atlas's moods **Boss** and fill it with tracks; the entrance then starts it, with a track by chance, and the art comes up about two seconds later so both arrive together. The window has a switch for it. Without such a mood nothing is played.

### Music and ambience

While you host, whatever Atlas's **Sound** page plays also plays on the player page, about two seconds behind you: music, ambience, moods, fades and echoes, as one sound in the mix you make. Nothing has to be set up or shared, and no file is sent. If opening a very large map holds Atlas up for longer than that, the music pauses once, and the page keeps more of it ready from then on.

- **How loud:** your levels for music, ambience and each sound count for everyone; Atlas's **master** volume is yours alone, so you can turn it down for your own ears. Each player has a speaker button with their own volume, and can turn it off.
- **Kept to yourself:** a track you try out in the library with **Preview sound** is never sent. **Keep Atlas's music to myself** (a command, the speaker in the Players' view, and a setting) stops all of it until you turn it on again. Sounds placed on a map and the dice's own sounds are not sent.
- **The first tap:** browsers play no sound on a page nobody has touched. A dot on the speaker button says so after a page was loaded again; any tap lets it play.
- **Where it plays:** Chrome, Edge and Firefox on computers, Chrome on Android, and Safari from version 26 on. An iPhone's ring switch silences it. Another browser says that it cannot, and everything else works there. Players who joined from a tab inside Obsidian don't hear it.
- **What it costs:** about 43 MB an hour of your upload for each player who listens. A player reached over a relay with a monthly limit uses that up; they can turn it off.

If you also talk over a call, wear headphones: your microphone would send the music a second time.

### Split the party

Right-click a scene tab → **Present to** → tick players to show them that tab. **Scenes** in Connect's toolbar buttons lists every tab the same way, and **Everyone back to the presented scene** brings them all back. Up to 4 scenes at once; players on a tab you are not on keep its last view.

![Split the party and bring everyone back](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/34-split-party.gif)

### Send a note

During a session, right-click a note → **Send to…** and pick anyone who plays in Obsidian. They are asked to **Allow** or **Decline**; allowed notes land in `Shared/<sender>/`. Players can send notes too, to the GM or each other. Parts you keep private (part tags) stay out.

![Send a note](https://raw.githubusercontent.com/evolJoaoBento/atlas-vtt-connect/main/docs/media/35-send-note.gif)

## Settings

Settings → Connect for Atlas VTT:

- **Signaling server / My own server:** how players find your session. The default works.
- **Relay (TURN) servers:** add one if players can't connect from strict networks (some offices, schools, mobile data).
- **Player page:** the web address in join links. Leave the default unless you host your own (see [DEVELOPING.md](DEVELOPING.md)).
- **Table name:** what players see your table called; your vault's name if left empty.
- **Players hear Atlas's music:** on unless you turn it off.
- **Keep online images on this device:** a player's Obsidian keeps map images, so the next session loads faster.
- **Log online play events:** writes a diagnostic log to the console, for bug reports.

## What doesn't work yet

On Atlas from Community plugins, Connect reads what Atlas leaves reachable, so a future Atlas release can break parts of it.

- Footprints of tokens seen in the dark aren't shown to players, and edges of sight are a little rougher than in Atlas's window.
- A map with a stretch-fit grid may not line up for players. Running timers show their last saved value. Atlas's marks and pings aren't relayed.
- Templates show their size to players only; the GM sees them without the label.
- **Sharing maps** and per-collection rules need an Atlas build with the extension API, which no released Atlas has yet. Notes are shared on any Atlas (Send to…, Share with…, Shared with me…).

## Servers and privacy

Connect uses these servers:

- PeerJS cloud signalling (`0.peerjs.com`) to connect players, unless you set your own server;
- the STUN servers `stun.l.google.com:19302` and `stun.cloudflare.com:3478`, to find a direct route;
- Cloudflare, only with **Second way in** on: a tunnel for players whose direct connection fails, sealed end to end;
- the player page at `evoljoaobento.github.io/atlas-vtt-connect`;
- any relay servers you add.

The game itself goes directly between you and your players. Details in [PRIVACY.md](PRIVACY.md).

## Coming from the online play preview

If you used the fork of Atlas VTT with online play built in, Connect takes over its settings, people and shares on its first start. A map someone shared with you before arrives once as a second scene, e.g. "Inn (2)", the next time it is updated; after that, updates replace it as before.

## Developing

Building, testing and releasing: [DEVELOPING.md](DEVELOPING.md).

## Licence

AGPL-3.0-only, see [LICENSE](LICENSE). Connect contains code from Atlas VTT (AGPL-3.0-only, © Fabian Urbanek) and open-source packages; credits in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
