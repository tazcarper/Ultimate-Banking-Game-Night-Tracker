// Game data for the US Monopoly Ultimate Banking edition (2015, B6677).
// Transcribed from the physical Title Deeds, Event cards and board.

export type ColorSet =
  | 'brown'
  | 'lightBlue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkBlue';

export interface Deed {
  /** Number printed on the Title Deed and board (1-22). */
  id: number;
  name: string;
  short: string;
  color: ColorSet;
  price: number;
  /** Rent at levels 1..5 (index 0 = level 1). */
  rents: [number, number, number, number, number];
}

export const COLOR_HEX: Record<ColorSet, string> = {
  brown: '#8b5a3c',
  lightBlue: '#8fd3f4',
  pink: '#d63fa0',
  orange: '#f39a1f',
  red: '#e03131',
  yellow: '#f5d90a',
  green: '#2f9e44',
  darkBlue: '#1c64d9',
};

export const COLOR_NAME: Record<ColorSet, string> = {
  brown: 'Brown',
  lightBlue: 'Light blue',
  pink: 'Pink',
  orange: 'Orange',
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  darkBlue: 'Dark blue',
};

export const DEEDS: Deed[] = [
  { id: 1, name: 'Mediterranean Avenue', short: 'Mediterr.', color: 'brown', price: 60, rents: [70, 130, 220, 370, 750] },
  { id: 2, name: 'Baltic Avenue', short: 'Baltic', color: 'brown', price: 60, rents: [70, 130, 220, 370, 750] },
  { id: 3, name: 'Oriental Avenue', short: 'Oriental', color: 'lightBlue', price: 100, rents: [80, 140, 240, 410, 800] },
  { id: 4, name: 'Vermont Avenue', short: 'Vermont', color: 'lightBlue', price: 100, rents: [80, 140, 240, 410, 800] },
  { id: 5, name: 'Connecticut Avenue', short: 'Connect.', color: 'lightBlue', price: 120, rents: [100, 160, 260, 440, 860] },
  { id: 6, name: 'St. Charles Place', short: 'St. Charles', color: 'pink', price: 140, rents: [110, 180, 290, 460, 900] },
  { id: 7, name: 'States Avenue', short: 'States', color: 'pink', price: 140, rents: [110, 180, 290, 460, 900] },
  { id: 8, name: 'Virginia Avenue', short: 'Virginia', color: 'pink', price: 160, rents: [130, 200, 310, 490, 980] },
  { id: 9, name: 'St. James Place', short: 'St. James', color: 'orange', price: 180, rents: [140, 210, 330, 520, 1000] },
  { id: 10, name: 'Tennessee Avenue', short: 'Tennessee', color: 'orange', price: 180, rents: [140, 210, 330, 520, 1000] },
  { id: 11, name: 'New York Avenue', short: 'New York', color: 'orange', price: 200, rents: [160, 230, 350, 550, 1100] },
  { id: 12, name: 'Kentucky Avenue', short: 'Kentucky', color: 'red', price: 220, rents: [170, 250, 380, 580, 1160] },
  { id: 13, name: 'Indiana Avenue', short: 'Indiana', color: 'red', price: 220, rents: [170, 250, 380, 580, 1160] },
  { id: 14, name: 'Illinois Avenue', short: 'Illinois', color: 'red', price: 240, rents: [190, 270, 400, 610, 1200] },
  { id: 15, name: 'Atlantic Avenue', short: 'Atlantic', color: 'yellow', price: 260, rents: [200, 280, 420, 640, 1300] },
  { id: 16, name: 'Ventnor Avenue', short: 'Ventnor', color: 'yellow', price: 260, rents: [200, 280, 420, 640, 1300] },
  { id: 17, name: 'Marvin Gardens', short: 'Marvin G.', color: 'yellow', price: 280, rents: [220, 300, 440, 670, 1340] },
  { id: 18, name: 'Pacific Avenue', short: 'Pacific', color: 'green', price: 300, rents: [230, 320, 460, 700, 1400] },
  { id: 19, name: 'North Carolina Avenue', short: 'N. Carolina', color: 'green', price: 300, rents: [230, 320, 460, 700, 1400] },
  { id: 20, name: 'Pennsylvania Avenue', short: 'Penn.', color: 'green', price: 320, rents: [250, 340, 480, 730, 1440] },
  { id: 21, name: 'Park Place', short: 'Park Place', color: 'darkBlue', price: 350, rents: [270, 360, 510, 740, 1500] },
  { id: 22, name: 'Boardwalk', short: 'Boardwalk', color: 'darkBlue', price: 400, rents: [300, 400, 560, 810, 1600] },
];

export const DEED_BY_ID: Record<number, Deed> = Object.fromEntries(DEEDS.map((d) => [d.id, d]));

export const SET_MEMBERS: Record<ColorSet, number[]> = DEEDS.reduce(
  (acc, d) => {
    (acc[d.color] ||= []).push(d.id);
    return acc;
  },
  {} as Record<ColorSet, number[]>,
);

export type Space =
  | { kind: 'go' }
  | { kind: 'jail' }
  | { kind: 'freeParking' }
  | { kind: 'goToJail' }
  | { kind: 'event' }
  | { kind: 'location' }
  | { kind: 'property'; deed: number };

/** 36 spaces clockwise from GO, 8 spaces between corners. */
export const BOARD: Space[] = [
  { kind: 'go' },
  { kind: 'property', deed: 1 },
  { kind: 'event' },
  { kind: 'property', deed: 2 },
  { kind: 'event' },
  { kind: 'property', deed: 3 },
  { kind: 'property', deed: 4 },
  { kind: 'location' },
  { kind: 'property', deed: 5 },
  { kind: 'jail' },
  { kind: 'property', deed: 6 },
  { kind: 'event' },
  { kind: 'property', deed: 7 },
  { kind: 'property', deed: 8 },
  { kind: 'property', deed: 9 },
  { kind: 'property', deed: 10 },
  { kind: 'location' },
  { kind: 'property', deed: 11 },
  { kind: 'freeParking' },
  { kind: 'property', deed: 12 },
  { kind: 'event' },
  { kind: 'property', deed: 13 },
  { kind: 'property', deed: 14 },
  { kind: 'property', deed: 15 },
  { kind: 'property', deed: 16 },
  { kind: 'location' },
  { kind: 'property', deed: 17 },
  { kind: 'goToJail' },
  { kind: 'property', deed: 18 },
  { kind: 'event' },
  { kind: 'property', deed: 19 },
  { kind: 'property', deed: 20 },
  { kind: 'event' },
  { kind: 'property', deed: 21 },
  { kind: 'location' },
  { kind: 'property', deed: 22 },
];

/** Board side (0-3) each deed sits on; corners divide the sides. */
export const DEED_SIDE: Record<number, number> = {};
/** Deeds in board order, used to find neighbours. */
export const DEED_ORDER: number[] = [];
/** Board space index of each deed. */
export const DEED_SPACE: Record<number, number> = {};
BOARD.forEach((s, i) => {
  if (s.kind === 'property') {
    DEED_SIDE[s.deed] = Math.floor(i / 9);
    DEED_ORDER.push(s.deed);
    DEED_SPACE[s.deed] = i;
  }
});

export const JAIL_SPACE = 9;
export const FREE_PARKING_SPACE = 18;
export const GO_SPACE = 0;

export function spaceName(i: number): string {
  const s = BOARD[i];
  switch (s.kind) {
    case 'property':
      return DEEDS.find((d) => d.id === s.deed)!.name;
    case 'go':
      return 'GO';
    case 'jail':
      return 'Jail';
    case 'freeParking':
      return 'Free Parking';
    case 'goToJail':
      return 'Go to Jail';
    case 'event':
      return 'an Event space';
    case 'location':
      return 'a Location space';
  }
}

/** Nearest property on each side, skipping non-property spaces and wrapping around corners. */
export function neighbours(deed: number): [number, number] {
  const i = DEED_ORDER.indexOf(deed);
  const n = DEED_ORDER.length;
  return [DEED_ORDER[(i - 1 + n) % n], DEED_ORDER[(i + 1) % n]];
}

export function deedsOnSide(side: number): number[] {
  return DEEDS.filter((d) => DEED_SIDE[d.id] === side).map((d) => d.id);
}

export const SIDE_NAME = ['GO to Jail', 'Jail to Free Parking', 'Free Parking to Go To Jail', 'Go To Jail to GO'];

// ---------------------------------------------------------------------------
// Event cards

export type EventEffect =
  | 'ownToFive'
  | 'ownSetUp'
  | 'ownSetDown'
  | 'ownSideUp'
  | 'ownSideDown'
  | 'ownUpNeighboursDown'
  | 'anyResetToOne'
  | 'moveAnywhere'
  | 'bothCollect200'
  | 'swap'
  | 'sendToJail'
  | 'gridlock'
  | 'onTheRun'
  | 'highwayTax';

export interface EventCard {
  id: number;
  title: string;
  flavour: string;
  instruction: string;
  effect: EventEffect;
}

export const EVENT_CARDS: EventCard[] = [
  { id: 1, title: 'Grand Designs', flavour: 'One of your properties gets a TV makeover!', instruction: 'Pick one of your properties. Its rent level jumps to 5.', effect: 'ownToFive' },
  { id: 2, title: 'Stop the Presses', flavour: 'Get the lowdown on a hot property!', instruction: 'Move to any property space. Buy it, auction it, or raise its rent level +1.', effect: 'moveAnywhere' },
  { id: 3, title: 'Love Is in the Air', flavour: 'Meet someone special right on your street!', instruction: 'Pick another player. You both collect 200.', effect: 'bothCollect200' },
  { id: 4, title: 'Eww! What Is That Smell?', flavour: 'The local sewer springs a leak!', instruction: 'Pick one of your properties. Rent drops -1 for that side of the board.', effect: 'ownSideDown' },
  { id: 5, title: 'House Party', flavour: 'The good times go on till late!', instruction: 'Pick one of your properties. Its rent jumps +1; your neighbours drop -1.', effect: 'ownUpNeighboursDown' },
  { id: 6, title: 'Crime Down', flavour: 'Police arrest local newspaper thief!', instruction: 'Pick one of your properties. Its colour set rent jumps +1.', effect: 'ownSetUp' },
  { id: 7, title: 'Pick Your Own', flavour: 'Catch someone stealing your prize tomatoes!', instruction: 'Send another player to Jail.', effect: 'sendToJail' },
  { id: 8, title: 'On the Run', flavour: 'The summer marathon shuts down the roads!', instruction: 'Players pay level 1 rent only for the next two rent payments.', effect: 'onTheRun' },
  { id: 9, title: 'What a Ride!', flavour: "Your local theme park builds the world's craziest roller-coaster!", instruction: 'Pick one of your properties. Rent jumps +1 for that side of the board.', effect: 'ownSideUp' },
  { id: 10, title: 'On the Map', flavour: 'The new railway station gets the go-ahead!', instruction: 'Pick one of your properties. Its colour set rent jumps +1.', effect: 'ownSetUp' },
  { id: 11, title: 'Boom Town', flavour: 'Property prices bounce back!', instruction: 'Move to any property space. Buy it, auction it, or raise its rent level +1.', effect: 'moveAnywhere' },
  { id: 12, title: 'Total Gridlock', flavour: 'Faulty traffic lights get the street in a jam!', instruction: 'All players move directly to Free Parking. Do not pass GO! If you are in Jail, stay there!', effect: 'gridlock' },
  { id: 13, title: "'Tis the Season", flavour: "You've caught that nasty cough going around!", instruction: 'Pick one of your properties. Its colour set rent drops -1.', effect: 'ownSetDown' },
  { id: 14, title: "It's a Boy!", flavour: 'Your new arrival wakes up the whole street!', instruction: 'Pick one of your properties. Its rent jumps +1; your neighbours drop -1.', effect: 'ownUpNeighboursDown' },
  { id: 15, title: 'Demolished', flavour: 'Your builders get the wrong address!', instruction: 'Pick any property. Its rent level resets to 1.', effect: 'anyResetToOne' },
  { id: 16, title: "Rover's Revenge", flavour: "Your pet pooch poops on someone's patio!", instruction: 'Pick any property. Its rent level resets to 1.', effect: 'anyResetToOne' },
  { id: 17, title: 'Tornado Alley', flavour: 'Hey, where did the roof go?', instruction: 'Pick any property. Its rent level resets to 1.', effect: 'anyResetToOne' },
  { id: 18, title: 'In the Money', flavour: 'Spend your lottery millions!', instruction: "Swap one of your properties with another player's property.", effect: 'swap' },
  { id: 19, title: 'Stargazing', flavour: 'The hottest A-list celebrity moves in next door!', instruction: 'Pick one of your properties. Its colour set rent jumps +1.', effect: 'ownSetUp' },
  { id: 20, title: 'Wibble Wobble', flavour: 'Sit in a bath of jelly with a friend for charity!', instruction: 'Pick another player. You both collect 200.', effect: 'bothCollect200' },
  { id: 21, title: 'Haunted House', flavour: 'Something strange is going on!', instruction: "Swap one of your properties with another player's property.", effect: 'swap' },
  { id: 22, title: 'Highway Tax', flavour: 'Your roads need repairs!', instruction: 'Pay 50 per property you own.', effect: 'highwayTax' },
  { id: 23, title: 'Deal of the Week', flavour: 'Word on the street says the market is booming!', instruction: 'Move to any property space. Buy it, auction it, or raise its rent level +1.', effect: 'moveAnywhere' },
];

export const EVENT_BY_ID: Record<number, EventCard> = Object.fromEntries(EVENT_CARDS.map((c) => [c.id, c]));

export const START_CASH = 1500;
export const GO_SALARY = 200;
export const LOCATION_FEE = 100;
export const JAIL_FEE = 100;
export const AUCTION_STEP = 20;
export const HIGHWAY_TAX_PER_PROPERTY = 50;
export const MAX_LEVEL = 5;
