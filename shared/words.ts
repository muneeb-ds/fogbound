export interface Pack { id: string; name: string; about: string; words: string[] }

const list = (s: string) => s.trim().split(/\s*,\s*|\s*\n\s*/).map((w) => w.toUpperCase());

/** Packs are plain lists: add a word anywhere, or a whole pack, and it shows up in the game. */
export const PACKS: Pack[] = [
  {
    id: 'everyday', name: 'Everyday', about: 'Familiar words with room to connect',
    words: list(`
anchor, apron, attic, badge, balcony, ball, bandage, banner, barrel, basket, bath, battery, beard, bell, belt, bench,
bicycle, blanket, blizzard, boot, bottle, bracelet, brick, bridge, broom, brush, bubble, bucket, button, cabin, cable,
calendar, camera, candle, canvas, carpet, cart, castle, ceiling, chain, chalk, chimney, circus, clock, cloud, coat, coin,
collar, comb, compass, corner, cotton, cradle, crown, cupboard, curtain, cushion, dentist, desk, diary, dice, doorbell,
drawer, dream, drum, dust, elbow, elevator, engine, envelope, eraser, factory, farmer, feather, fence, ferry, finger,
fireplace, flag, flashlight, flood, flute, forest, fountain, frame, freckle, garage, garden, gate, ghost, gift, glove,
glue, goggles, grandmother, guitar, hammer, hammock, handle, hat, helmet, highway, hinge, hospital, hotel, hourglass, ice,
island, jacket, jar, jewel, jigsaw, judge, kettle, keyboard, kite, knee, knot, ladder, lamp, lantern, laundry, lawn,
leather, letter, library, lipstick, locker, luggage, magnet, mailbox, map, marble, market, mask, mattress, medal, mirror,
mitten, moustache, museum, nail, napkin, necklace, needle, newspaper, night, notebook, nurse, office, orchestra, oven,
package, paint, pajamas, palace, paper, parachute, parade, passport, pencil, perfume, photograph, piano, pillow, pipe,
pirate, plumber, pocket, poster, prison, puddle, puppet, purse, puzzle, quilt, radio, raft, railway, rainbow, razor,
receipt, ribbon, robot, roof, rope, rug, sail, sandal, scarf, school, scissors, shadow, shelf, shovel, shower, sidewalk,
signature, silver, skeleton, sleeve, slipper, smoke, snowman, soap, sock, sofa, spiral, sponge, spoon, staircase, stamp,
statue, storm, string, suitcase, summer, sunrise, sweater, swing, tailor, teacher, tent, thermometer, thread, ticket,
tie, toothbrush, towel, tower, toy, traffic, trampoline, treasure, tunnel, twin, umbrella, uniform, vacuum, valley, vase,
vault, village, violin, wagon, waiter, wallet, wardrobe, waterfall, wedding, wheel, whistle, wig, window, winter, wool,
wrench, yard, zipper`),
  },
  {
    id: 'twofaced', name: 'Two-faced', about: 'Words with more than one meaning',
    words: list(`
arch, bank, bar, bark, bat, bill, block, bolt, boom, bow, bowl, box, bug, bulb, cabinet, cap, capital, case, cast, change,
charge, check, chest, chip, clip, club, coach, column, conductor, cone, copy, count, court, crane, cricket, cross, current,
cycle, date, deck, degree, diamond, draft, draw, dressing, drill, drop, duck, express, face, fair, fan, field, figure,
file, film, fire, fly, foil, foot, fork, foul, gear, grade, grave, gum, hail, ham, hide, hood, horn, iron, jam, key, kid,
lap, leaves, light, line, litter, lock, log, mass, match, mine, mint, model, mold, mole, mouse, mug, note, novel, nut,
organ, pack, palm, park, patient, pen, pitch, pitcher, plant, plate, plot, point, poker, pool, port, pound, press, pupil,
racket, range, record, ring, rock, root, row, ruler, saw, scale, school, seal, season, second, sentence, sink, spell,
spring, square, stable, staff, star, stick, stock, strike, suit, swallow, table, tank, tap, temple, tick, tip, toast,
track, train, trunk, vessel, watch, wave, well, yarn`),
  },
  {
    id: 'pantry', name: 'Pantry', about: 'Food, drink and the kitchen',
    words: list(`
almond, apple, avocado, bacon, bagel, banana, barbecue, basil, beetroot, biscuit, blender, bread, broth, buffet, burger,
butter, cake, candy, caramel, carrot, cereal, champagne, cheese, cherry, chili, chocolate, cinnamon, coconut, coffee,
cookie, corn, cucumber, cupcake, curry, custard, dough, dumpling, egg, espresso, falafel, flour, freezer, fudge, garlic,
ginger, grape, gravy, grill, honey, hummus, ketchup, kitchen, ladle, lasagna, lemon, lentil, lettuce, lobster, mango,
marshmallow, meatball, melon, menu, milkshake, muffin, mushroom, mustard, noodle, oatmeal, olive, omelette, onion, orange,
oyster, pancake, papaya, pasta, peach, peanut, pepper, pickle, picnic, pie, pineapple, pizza, popcorn, potato, pretzel,
pudding, pumpkin, recipe, restaurant, rice, saffron, salad, salmon, salsa, salt, sandwich, sauce, sausage, soup, spatula,
spinach, steak, strawberry, sugar, sushi, syrup, taco, tea, tofu, tomato, vanilla, vinegar, waffle, walnut, whisk, yogurt`),
  },
  {
    id: 'wild', name: 'Wild', about: 'Animals, weather and landscape',
    words: list(`
acorn, alligator, ant, antler, autumn, avalanche, bamboo, beach, bear, beaver, bee, beetle, blossom, boulder, breeze,
buffalo, butterfly, cactus, camel, canyon, caterpillar, cave, cheetah, claw, cliff, clover, cobra, coral, coyote, crab,
crow, deer, desert, dew, dolphin, donkey, dragonfly, drought, dune, eagle, earthquake, elephant, falcon, fern, flamingo,
fox, frog, frost, geyser, giraffe, glacier, goat, gorilla, grass, hare, hawk, hedgehog, herd, hibernation, hippo, hive,
horizon, hurricane, iceberg, ivy, jaguar, jellyfish, jungle, kangaroo, koala, lagoon, lake, leopard, lightning, lion,
lizard, meadow, mist, monkey, moose, mosquito, moss, mountain, mud, nest, ocean, octopus, orchid, ostrich, otter, owl,
panda, panther, parrot, peacock, pebble, penguin, petal, pigeon, pine, pond, porcupine, rabbit, raccoon, rain, raven,
reindeer, rhino, river, rose, scorpion, shark, sheep, shell, sloth, snail, snake, sparrow, spider, squirrel, sunflower,
swamp, swan, thorn, thunder, tide, tiger, tornado, tortoise, tulip, turkey, volcano, vulture, walrus, wasp, web, whale,
willow, wolf, zebra`),
  },
  {
    id: 'atlas', name: 'Atlas', about: 'Countries, cities and landmarks',
    words: list(`
Alaska, Alps, Amazon, Amsterdam, Antarctica, Arctic, Argentina, Athens, Australia, Bali, Bangkok, Barcelona, Beijing,
Berlin, Bermuda, Brazil, Brussels, Budapest, Cairo, California, Canada, Caribbean, Casablanca, Chicago, Chile, China,
Colombia, Copenhagen, Cuba, Delhi, Denmark, Dubai, Dublin, Edinburgh, Egypt, England, Equator, Ethiopia, Everest, Fiji,
Finland, Florence, Florida, France, Geneva, Germany, Greece, Greenland, Hawaii, Himalayas, Hollywood, Hungary, Iceland,
India, Indonesia, Ireland, Istanbul, Italy, Jamaica, Japan, Jerusalem, Jordan, Karachi, Kenya, Kyoto, Lahore, Lebanon,
Lisbon, London, Madagascar, Madrid, Malaysia, Marrakesh, Mecca, Mediterranean, Melbourne, Mexico, Miami, Milan, Monaco,
Morocco, Moscow, Mumbai, Nairobi, Nepal, Netherlands, Nigeria, Nile, Norway, Oxford, Pacific, Pakistan, Panama, Paris,
Peru, Petra, Poland, Portugal, Prague, Pyramid, Rome, Sahara, Scotland, Seoul, Siberia, Sicily, Singapore, Spain,
Stockholm, Sweden, Switzerland, Sydney, Texas, Thailand, Tibet, Tokyo, Turkey, Vatican, Venice, Vienna, Vietnam, Wales,
Warsaw, Zanzibar, Zurich`),
  },
  {
    id: 'spotlight', name: 'Spotlight', about: 'Film, music, theatre and art',
    words: list(`
accordion, acrobat, actor, album, animation, applause, audience, audition, award, ballad, ballet, banjo, bass, bestseller,
billboard, blockbuster, broadcast, cartoon, cello, chapter, choir, chorus, cinema, clarinet, clown, comedy, comic, concert,
costume, critic, curator, cymbal, dance, detective, dialogue, director, disguise, documentary, doodle, duet, easel, encore,
episode, fairytale, fame, festival, fiction, finale, flashback, gallery, genre, graffiti, harmony, harp, headline,
headphones, hero, improvisation, instrument, interview, jazz, jester, juggler, karaoke, lens, limerick, lyrics, magazine,
magician, makeup, masterpiece, matinee, melody, microphone, mime, monologue, montage, mosaic, mural, musical, mystery,
narrator, opera, origami, palette, pantomime, performance, playlist, podcast, poem, portrait, premiere, producer, prop,
publisher, quartet, rapper, red carpet, rehearsal, remix, rhyme, rhythm, romance, saxophone, script, sculpture, sequel,
sketch, solo, soprano, soundtrack, spotlight, stage, studio, stunt, suspense, tango, tattoo, television, tenor, theatre,
trailer, trilogy, trumpet, ukulele, usher, ventriloquist, villain, vinyl, waltz, watercolor, western`),
  },
  {
    id: 'laboratory', name: 'Laboratory', about: 'Science, space and technology',
    words: list(`
acid, algebra, algorithm, alien, android, antenna, antibiotic, artery, asteroid, astronaut, atmosphere, atom, axis,
bacteria, balloon, beaker, big bang, binary, biology, blood, bone, brain, calculator, carbon, cell, chemistry, circuit,
clone, code, comet, computer, constellation, copper, crater, crystal, database, density, dinosaur, diode, eclipse, element,
electricity, energy, equation, evolution, experiment, explosion, fossil, fraction, friction, galaxy, gas, gene, geometry,
glucose, gravity, hacker, heart, helium, hologram, hormone, hydrogen, hypothesis, infinity, internet, invention, laser,
launch, lava, lever, liquid, lung, machine, magnetism, mars, mercury, metal, meteor, microscope, molecule, moon, mutation,
neon, neuron, nucleus, orbit, oxygen, parasite, password, pendulum, pixel, planet, plasma, plastic, pollen, prism, proton,
pulley, pulse, radar, radiation, reactor, reflex, rocket, rust, satellite, saturn, scientist, sensor, server, signal,
skull, software, solar, spectrum, static, submarine, symptom, telescope, theory, turbine, universe, uranium, vaccine,
vacuum, velocity, virus, vitamin, volt, voltage, wavelength, x-ray, zero`),
  },
  {
    id: 'legends', name: 'Legends', about: 'Myth, magic and history',
    words: list(`
alchemy, amulet, ancestor, angel, archer, armor, arrow, artifact, banshee, barbarian, baron, blacksmith, cannon, catapult,
cauldron, centaur, chariot, colony, conquest, council, coven, crusade, crypt, curse, cyclops, dagger, demon, destiny,
dragon, duel, dungeon, dwarf, dynasty, elf, elixir, emperor, empire, enchantment, exile, explorer, fable, fairy, feast,
fortress, fortune, genie, giant, gladiator, goblin, goddess, gold, griffin, guild, hermit, hieroglyph, immortal, invasion,
jinx, joust, kingdom, knight, kraken, labyrinth, legion, loot, maze, medusa, mermaid, merlin, minotaur, monk, monster,
moat, mummy, muse, nomad, oath, ogre, omen, oracle, peasant, pharaoh, phoenix, plague, poison, potion, prince, prophecy,
quest, rebellion, relic, revolution, riddle, ritual, rune, saddle, samurai, scepter, scroll, shaman, shield, shipwreck,
siege, siren, sorcerer, spear, sphinx, spirit, squire, sultan, sword, talisman, throne, titan, tomb, torch, tournament,
traitor, treaty, tribe, trident, troll, unicorn, vampire, viking, warrior, werewolf, witch, wizard, zombie`),
  },
  {
    id: 'fulltime', name: 'Full time', about: 'Sport, games and competition',
    words: list(`
archery, arena, athlete, backpack, badminton, barbell, baseball, basketball, baton, beginner, billiards, bishop, boxing,
bronze, captain, cards, champion, checkers, cheerleader, chess, climber, coaster, controller, crossbar, crossword, cue,
dart, dive, domino, dribble, exercise, fencing, finish, fitness, football, forward, frisbee, gambler, goal, golf,
goalkeeper, gymnast, halftime, hockey, hoop, horseshoe, hurdle, injury, javelin, jersey, jockey, jogger, joker, joystick,
judo, jump, karate, karting, kick, lane, league, lottery, marathon, mascot, muscle, net, obstacle, offside, oar, olympics,
opponent, paddle, pawn, pedal, penalty, pinball, pit stop, podium, puck, race, racetrack, raffle, referee, relay, rink,
rival, rodeo, roulette, rugby, sailing, score, scoreboard, scuba, shuttlecock, skateboard, skating, ski, slalom, snooker,
snowboard, soccer, spectator, spin, sprint, squad, stadium, stopwatch, stretch, sumo, supporter, surfboard, swimmer,
tackle, target, team, tennis, trophy, umpire, underdog, victory, volleyball, whistle, wicket, wrestler, yoga`),
  },
];

export const PACK_IDS = PACKS.map((p) => p.id);

/** Every distinct word available to a room. */
export function pool(packIds: string[], custom: string[]): string[] {
  const words = PACKS.filter((p) => packIds.includes(p.id)).flatMap((p) => p.words);
  return [...new Set([...words, ...custom])];
}

/** Tidy a pasted list: one word per line or comma separated. */
export function parseCustomWords(text: string): string[] {
  const words = text.split(/[\n,;]+/).map((w) => w.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en'))
    .filter((w) => w.length > 0 && w.length <= 20);
  return [...new Set(words)].slice(0, 400);
}
