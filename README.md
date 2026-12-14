# Game Night Banker

A web app that replaces the electronic banking unit from the Monopoly Ultimate Banking board game (US edition, 2015, B6677). You play on the physical board with real dice and tokens; the app keeps every balance, owner and rent level, and you tell it what happened instead of scanning cards.

## How it works

- **Tap the space you landed on.** The sheet shows only the actions that apply: buy or auction an unowned property, pay rent to the owner, or raise the rent on your own.
- **Event cards** are picked from a searchable grid. Cards that target a property or a player ask for it, and preview exactly what will change before you confirm.
- **Quick actions** in the dock: Passed GO (+200), Event card, Location (pay 100 then pick the property), Jail, End turn.
- **Auctions** run on a 5-second clock that restarts on every +20 bid. A manual-entry fallback is there too.
- **Debt**: when a payment is more than a player's cash, they hand over properties at purchase price until it's covered. Bankruptcy ends the game and shows final standings.
- **Undo anything** from the toolbar, the board centre or the history. The game saves in the browser after every action.
- **Token positions**: tapping a space marks who is standing there (including Just Visiting and Free Parking), and tokens show on the board map.
- The board centre always says what to change on the physical board, e.g. "Move the house on Boardwalk to level 3".

Rules come from the rulebook plus the house rulings in [`docs/game-data/event-cards.md`](docs/game-data/event-cards.md).

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # rules engine tests
npm run build      # static build in dist/
npm run build:single  # one self-contained dist-single/index.html
```

## Layout

- `src/data/game.ts`: board (36 spaces), 22 Title Deeds, 23 Event cards.
- `src/engine/engine.ts`: pure rules engine. The game is the player setup plus a list of actions; state is a replay, so undo just drops the last action.
- `src/ui/`: React screens (setup, board, sheets, auction, debt, game over, effects and sounds).
