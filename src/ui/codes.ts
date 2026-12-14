// Game codes are three random words, like "squid-juggles-pancakes": easy to read out
// across the table, hard to guess (about 4 million combinations).

const WHO = `squid otter llama walrus badger panda koala lobster penguin moose beaver goose ferret hamster raccoon gecko
iguana toucan parrot pelican flamingo octopus narwhal dolphin manatee seal puffin owl falcon heron swan duck pigeon
sparrow robin crow raven magpie bison yak camel alpaca zebra giraffe hippo rhino tapir lemur gibbon gorilla monkey
sloth armadillo hedgehog porcupine skunk weasel mink marten wombat wallaby kangaroo platypus dingo jackal coyote
wolf fox lynx bobcat cougar panther tiger lion cheetah leopard jaguar hyena meerkat mongoose chipmunk squirrel
gopher mole shrew vole rabbit hare donkey mule pony horse goat sheep lamb pig piglet cow calf bull ox chicken
rooster turkey quail emu ostrich kiwi dodo yeti dragon unicorn griffin goblin troll wizard pirate ninja robot
viking knight jester baker chef barber dentist plumber farmer sailor captain astronaut cowboy mermaid gnome elf
giant snail slug crab shrimp prawn clam oyster mussel starfish jellyfish eel salmon trout tuna cod herring
sardine anchovy carp catfish piranha shark whale orca beetle cricket moth butterfly bee wasp hornet ant termite
frog toad newt salamander turtle tortoise lizard chameleon cobra python viper hamster` .split(/\s+/);

const DOES = `swims juggles bakes paints knits sings dances skates surfs hikes naps snores yodels whistles hums bowls
golfs fishes sails rows paddles climbs jogs sprints skips hops tumbles wobbles giggles chuckles grumbles
mumbles ponders wanders gallops waddles slides spins twirls flips stacks counts sorts borrows trades sells buys
collects hoards hides finds loses chases catches tosses throws kicks bounces rolls folds stirs whisks fries grills
roasts toasts slurps munches nibbles gobbles sips tastes sniffs tickles hugs wrestles teaches studies learns
reads writes draws sketches builds fixes polishes washes scrubs sweeps irons sews weaves glues tapes ties wraps
unwraps packs unpacks delivers mails orders invents designs plants waters grows prunes harvests milks herds
feeds walks rides drives steers parks races tows lifts carries pushes pulls drags hauls juggles` .split(/\s+/);

const WHAT = `lessons pancakes waffles muffins bagels donuts pretzels noodles dumplings tacos burritos nachos pickles
radishes turnips carrots potatoes onions peppers lemons limes mangoes melons cherries grapes plums peaches pears
apples bananas coconuts pumpkins acorns pinecones marbles buttons pebbles crayons pencils erasers stickers
postcards stamps coins tokens tickets receipts invoices mortgages loans dividends bonds taxes rents deeds hotels
houses castles towers bridges tunnels lighthouses windmills igloos tents hammocks pillows blankets socks mittens
scarves hats boots slippers sandals umbrellas kites balloons bubbles candles lanterns trumpets tubas banjos
ukuleles kazoos drums cymbals bells whistles harmonicas accordions violins pianos puzzles riddles jokes stories
poems songs dreams wishes secrets rumors spreadsheets sandwiches casseroles smoothies milkshakes sundaes
cupcakes cookies brownies biscuits croissants omelettes noodles meatballs sausages hotdogs burgers fries
pizzas lasagnas spaghetti risottos soups stews chowders sushi teacups saucers spoons forks ladles kettles
teapots toasters blenders mixers rakes shovels buckets wheelbarrows tractors canoes kayaks rafts submarines
rockets satellites comets planets meteors` .split(/\s+/);

const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
export const WORDS = { who: uniq(WHO), does: uniq(DOES), what: uniq(WHAT) };

const pick = (list: string[]) => {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return list[n[0] % list.length];
};

export const newCode = () => `${pick(WORDS.who)}-${pick(WORDS.does)}-${pick(WORDS.what)}`;

/** Tidy what someone typed or pasted: "Squid Juggles Pancakes", a full link, extra spaces… */
export function normalizeCode(input: string): string {
  const s = input.trim().toLowerCase();
  const fromLink = /\/game\/([a-z0-9-]+)/.exec(s);
  return (fromLink ? fromLink[1] : s)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}
