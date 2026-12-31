<div align="center">

# 🎩 Game Night Banker

**A free, fan-made banking app for the Monopoly Ultimate Banking board game, running in any browser.**

### [▶ Open the app](https://game-night-banker.vercel.app/)

Keep every balance, deed and rent level on a phone, tablet or laptop, without the beeping box in the middle of the table.

[![License: MIT](https://img.shields.io/badge/License-MIT-f5c84c.svg)](LICENSE)
![Built with React](https://img.shields.io/badge/React-19-56B4E9?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Fan made](https://img.shields.io/badge/fan--made-not%20official-CC79A7)

<img src="docs/screenshots/desktop.jpg" alt="Game Night Banker on a laptop: player balances on the left, the 3D board on the right with a small building on every property and a landscape in the middle, and quick actions below it" width="860">

</div>

---

## 👋 What is this?

The **MONOPOLY Ultimate Banking** board game comes with an electronic banking unit. You tap cards on it to pay rent, buy property and play Event cards. It works, but batteries die and the screen is small. Having one box in the middle of the table also means everyone keeps leaning over to read it.

**Game Night Banker** is a fan-made web app that does the unit's job. You still play on the real board, roll the real dice and move the real tokens. Instead of scanning a card, you **tap the space you landed on**, and the app takes care of the money, ownership and rent levels. That also makes it handy if your banking unit is broken or missing.

> [!IMPORTANT]
> **This is a score tracker, not a game.** You need a copy of the board game to play, with its real board, dice and tokens. The 3D board on screen is a map of the one on your table, and the app only replaces the banking unit's bookkeeping.

### ✨ Highlights

| | |
|---|---|
| 🎯 **Tap where you landed** | Each space opens a card that shows only the moves that apply, like *Buy*, *Pay rent* or *Raise rent*. |
| 🃏 **Event cards without scanning** | Search all 23 cards by name or effect, and see exactly what will change before you confirm. |
| 🌆 **A 3D board** | Every property has its own little neighbourhood, and the middle is a landscape of mountains, woods and a lake. [Take a look](#-the-3d-board). |
| 🚗 **Ride along** | When a token moves, the camera drops to the street and follows it past the houses. Tap to skip ahead. |
| 🪙 **Money you can see move** | Coins fly from the payer to the owner and balances roll up or down, so nobody has to ask what just happened. |
| 👑 **See who's winning** | The scoreboard follows turn order. Tap **Leaders** to sort it by worth, cash plus property, and it keeps re-sorting as money moves. |
| 🏠 **Board sync hints** | After every move the app tells you what to change on the physical board, e.g. *"Move the house on Boardwalk to level 3."* |
| 📍 **Token tracking** | Every player's token shows on the map, including **Just Visiting** and jailed players. |
| ⏱️ **Timed auctions** | Each tap bids +20, and the 5-second clock restarts after every bid. |
| ↶ **Undo anything** | Every action can be rolled back from the toolbar or the history. |
| 💾 **Saves itself** | Close the tab and come back later. The game picks up where you left off. |
| 📱 **Phone, tablet or laptop** | The layout adapts to whatever's on the table. Big buttons sit in thumb reach, and the screen stays awake. |
| 🔊 **Sounds and haptics** | Ka-chings, fanfares and a little buzz on Android. Mute them in ⚙ Settings. |

---

## 🌆 The 3D board

The map isn't just coloured squares. All 22 properties have their own building, and the closer you get to Boardwalk, the grander they are.

<div align="center">
<img src="docs/screenshots/neighborhoods.jpg" alt="The buildings for all 22 properties grouped by colour set, from mobile homes on Mediterranean to a gold-spired skyscraper on Boardwalk" width="760">
</div>

- 🏘️ **Eight neighbourhoods.** Each colour set is a different place, from a New England fishing village to San Francisco Victorians. The set's colour shows up in doors, awnings, trim and flags.
- 🏔️ **A landscape in the middle.** The land matches the houses beside it: desert mesas by the adobe homes, a ski mountain by the luxury ones, a palm beach by the Miami hotels, all around one lake.
- 🚗 **Street-level rides.** When one token moves forward, the camera swoops down and chases it from just behind, around the corners and back up to the board. Faint lines on the street mark each space. The car bounces along the road, the ship sails a canal, and the jet and helicopter take off and land.
- 🎣 **Signs of life.** Boats sail slowly round the lake while someone fishes from one of them, deer graze in the woods, and birds move from tree to tree. Now and then something bigger happens: a skier carves down the mountain, dolphins cross the bay, or a balloon goes up. Only one at a time, so you have to be looking.
- 👆 **Never in the way.** Balances and buttons stay on screen the whole time, and a tap on the view skips ahead. You can slow every animation to half speed or double it under ⚙.

<div align="center">
<img src="docs/screenshots/drive.webp" alt="Animation: the camera drops from the board to the street, chases the red car round the corner past pink hotels, then rises back to the board, where the hotel just bought fills with color" width="600">
</div>

A property nobody owns looks like a plain white model. Buy it, and it fills with color and the lights come on.

The buildings show what a property costs to buy, not its rent. Rent and house levels are on the tags beside each property.

---

## 🎲 How to play with it

### 1. Set up the table

1. Set up the board game as usual, but leave the banking unit in the box.
2. Open the app and tap **Start game**. You can name the game later from its ⚙ menu. Each game gets a random three-word code, like `squid-juggles-pancakes`, and its own address (`/game/squid-juggles-pancakes`), so several games can run at once. Tap **Share** to send the code or link; other players can type it in under **Join a game**.
3. Tap **2 to 4 tokens**, add names if you like, then tap **Next: who goes first?**
4. Drag the players around the table to match where you're sitting, then tap **Spin** to pick who goes first at random. **Reroll** picks someone else, or tap a player to start with them. Play runs clockwise.
5. Tap **Start game**. Everyone gets **M1,500**.

<div align="center">
<img src="docs/screenshots/home.jpg" alt="The home screen: the Game Night Banker logo above a New game card and a Join a game card" width="430">
<img src="docs/screenshots/turn-order.jpg" alt="Four players seated around a table, with the arrow pointing at the Jet, who goes first" width="384">
</div>

Games save after every action. With cloud saves switched on (see *Deploying*), you can open the same game on another phone or tablet and it stays in step. Without them, games are kept on the device you're using.

### 2. On your turn

Roll, move your token on the real board, then tell the app where you landed:

| You landed on… | Tap… | What the app does |
|---|---|---|
| 🏘️ **An unowned property** | that space on the map | **Buy** at the board price, or start an **Auction** |
| 💸 **Someone else's property** | that space | **Pay rent** at its current level. Rent then climbs one level, up to level 5 |
| 🏡 **Your own property** | that space | **Raise rent** one level |
| ⭐ **An Event space** | the space, or **★ Event card** | Pick the card you drew and follow the prompts |
| 📍 **A Location space** | the space, or **⌖ Location** | Pay M100, then tap the property you moved to |
| ➜ **GO** (or passed it) | the GO corner, or **+200 Passed GO** | Collect M200 |
| ▦ **Just Visiting** | the Jail corner | Marks your token as visiting. Nothing else happens |
| ⛓ **Go to Jail** | the Go to Jail corner | Sends you to Jail. No GO salary |
| 🅿️ **Free Parking** | the Free Parking corner | Relax, nothing happens |

When you're done, tap **▶ End turn** (or press the **spacebar** on a keyboard) and the next player lights up.

> [!TIP]
> The paying player defaults to **whoever's turn it is**. Need someone else? Tap their name in the "Who landed here?" row first.

<div align="center">
<img src="docs/screenshots/property.jpg" alt="A property card showing the five rent levels as a ladder with the current level lit" width="420">
<img src="docs/screenshots/phone.jpg" alt="The app on a phone: four player balances, the board map and the action buttons" width="200">
</div>

### 3. Event cards

Tap **★ Event card**, then search or scroll for the card you drew. Try typing *rent*, *jail* or *swap*.

- 🏠 **Cards that hit a property** ask you to pick it on the board. The ones you can choose slide in towards the middle, and the rest go dim.
- 👥 **Cards that involve another player** ask who.
- 🧭 **Cards that move you** let you tap the property you moved to. You can then buy it, auction it or raise its rent. You never pay rent and never collect GO salary when an Event card moves you.
- 👀 A **preview** shows exactly what will happen, such as *4→3* houses beside each property it changes, before you confirm.

<div align="center">
<img src="docs/screenshots/events.jpg" alt="The searchable Event card picker" width="415">
<img src="docs/screenshots/event-pick.jpg" alt="Playing What a Ride! on Tennessee Avenue: the board dims, and the properties it changes show their house counts, such as 3→4" width="415">
</div>

### 4. Colour sets, auctions and Jail

- 🌈 **Colour-set bonus:** when the last property in a colour set is bought, rent in that set jumps. It goes up **+2** if one player owns the whole set, or **+1** if the set is split between players. This only happens the first time the set is completed. The neighbours celebrate with a quick block party, and then the new rents go up.
- 🔨 **Auctions:** tap **Start auction**, then tap your own colour to bid. The highest bidder when the clock hits zero wins and pays automatically. Players in Jail can't bid. You can also enter a result by hand.
- 🔒 **Jail:** pay M100, or tap **Rolled a double**. While you're in Jail you can't collect rent or bid in auctions, and you have to leave before you can buy, pay rent or land anywhere else.

### 5. Running out of money

If a payment is more than a player's cash, the app takes all their cash and then asks them to **hand over properties**. Each property counts at its purchase price, and any change comes back as cash. Properties go to the player you owe at their current rent level, or back to the bank if you owe the bank.

If you can't cover the debt, you're **bankrupt** 💥 and the game ends. The app ranks everyone by cash plus property value. A tie goes to the player who owns the most expensive single property. 👑

<div align="center">
<img src="docs/screenshots/scorecard.jpg" alt="The final scorecard, with the winner on top and every player's cash, property and total, in front of the board at dusk with fireworks and cheering crowds" width="760">
</div>

---

## 📏 House rulings

The rulebook leaves a few cases open. This app plays them like this:

- **"That side of the board"** cards affect **every** owned property on that side, whoever owns it.
- **Neighbours** are the nearest property on each side, skipping Event, Location and corner spaces and wrapping around corners. You can be your own neighbour.
- **On the Run** makes the next two rent payments anyone makes cost level-1 rent.
- **Love Is in the Air / Wibble Wobble:** both players collect M200.
- **Swaps** (In the Money, Haunted House) keep each property's rent level and never trigger a colour-set bonus.
- **Owner in Jail:** whoever lands on their property pays no rent, and the rent level doesn't rise.

Need a different ruling for your table? Open a player's card and use **Adjust balance by hand**, or [open an issue](../../issues).

---

## 🛠️ For developers

```bash
npm install
npm run dev           # start a local dev server
npm test              # run the rules engine tests (Vitest)
npm run build         # production build → dist/
npm run build:single  # one self-contained HTML file → dist-single/index.html
```

### 🧠 How it's built

- **React 19 + TypeScript + Vite**, with no UI framework. The styling is hand-written CSS.
- **`src/engine/engine.ts`** is a pure, UI-free rules engine. A game is stored as the player setup plus a list of actions, and the current state is a replay of that list. That's what makes unlimited undo and save/resume trivial.
- **`src/data/game.ts`** holds the board layout (36 spaces), the 22 Title Deeds and the 23 Event cards for the 2015 US edition.
- **`api/games/`** holds the cloud-save functions (Vercel Functions talking to Upstash's REST API). Each game is saved with a revision number, and a save based on an old revision is refused, so two devices can't overwrite each other.
- **`src/ui/store.ts`** keeps each game on the device and in step with the cloud, checking for other devices' moves every few seconds.
- **`src/ui/`** holds the screens: setup, board map, property and Event sheets, auction, debt, game over, and the effects layer (coins, sounds, confetti).
- **`src/ui/speed.ts`** is the one place that sets how fast animations play.
- **`src/ui/three/`** is the 3D board layer (Three.js, lazy-loaded): a neighbourhood on every property (`hoods.ts`), the landscape in the middle (`land.ts`, painted by `land-paint.ts` and planted by `land-plants.ts`), the brick, glass and leaves everything is made of (`surfaces.ts`), the people and animals living in it (`life.ts`), animated tokens (`models.ts`), quick-build houses, jail bars and particle effects. When one piece moves, the camera follows it along its street (`drive.ts`); tap the view to skip ahead. Browsers without WebGL fall back to 2D sprites.
- Player colours match the game's pieces: red car, blue ship, white jet, green helicopter. Every player is also shown by their token, so nothing relies on colour alone. Animations always play, even with the OS reduce-motion setting on.

### 🎬 Animation Lab

There's a hidden test page for reviewing the token, house and jail animations. Go to `/lab` (or add `#lab` to the end of the app's address, for example `http://localhost:5173/#lab`). You can pick a token and a scenario, slow it down, pause it and loop it. It isn't linked from the app itself.

### 🚀 Deploying

The repo is set up for **Vercel** (`vercel.json`). Import it at [vercel.com/new](https://vercel.com/new), and every push to `main` redeploys.

**Cloud saves (optional).** Games are stored in a free **Upstash Redis** database through two small functions in `api/games/`.
1. In your Vercel project, open **Storage**, choose **Upstash → Redis** from the Marketplace, create a free database and connect it to the project. This adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` environment variables.
2. Redeploy.

Without those variables, or on any static host serving `dist/`, the app still works and keeps games on each device. Games can only be opened with their code: there is no list of games on the server, and the codes are random (about 3.4 million combinations). Games that haven't been played for 90 days are cleared out.

### 🔎 Search and AI assistants

What search engines and AI assistants read is plain HTML in `index.html`: the page title, the description and the guide under the home screen. Many AI crawlers don't run JavaScript, so keep that text there rather than in React. Game pages (`/game/...`) are kept out of search results by a `noindex` header in `vercel.json`. If the app moves to another address, update it in `index.html`, `public/robots.txt` and `public/sitemap.xml`.

### 🤝 Contributing

Bug reports, house-rule toggles, other editions and translations are all welcome. Please keep game content limited to what the app needs to identify cards and spaces.

---

## ⚖️ Fan project notice

**Game Night Banker is an unofficial, non-commercial fan project.** It is not affiliated with, endorsed by, sponsored by or approved by Hasbro, Inc.

**MONOPOLY**, the **Ultimate Banking** name, the board design, property names, card titles and all related game elements are **trademarks and copyrights of Hasbro, Inc.** They appear here only to identify the game the app works with. No artwork, logos or audio from the game are included.

This app is meant to be used **alongside a copy of the board game you own**. If you enjoy it, support the creators and [buy the game](https://shop.hasbro.com/). 🎲

## 📄 License

The **source code** is released under the [MIT License](LICENSE). The license does **not** cover Hasbro's trademarks or game content described above.

<div align="center">

Made with ❤️ for game night.

</div>
