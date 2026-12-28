// The kinds of place a passenger might ask for, and the notebook that records
// the ones the driver has found. `label` is what the notebook calls a kind;
// `name` is only the fallback for a place with no name of its own.
export const CITY_PLACES = Object.freeze({
  clock: { name: 'Clocktower', label: 'Clocktower square', short: 'Clock tower & square', color: '#eac482', description: 'A tall clock tower over a paved square.' },
  market: { name: 'Market', label: 'Market hall', short: 'Market hall & stalls', color: '#ee9a78', description: 'A vaulted market hall, its stalls out on the paving in front.' },
  garden: { name: 'Gardens', label: 'Botanical garden', short: 'Glasshouse & flower beds', color: '#a7cfaa', description: 'A glasshouse in a paved circle, with flower beds along the walks.' },
  depot: { name: 'Tram Depot', label: 'Tram depot', short: 'Trams & workshops', color: '#8fbfce', description: 'Sawtooth workshops, tracks out of their doors and a tram on the siding.' },
  art: { name: 'Sculpture Park', label: 'Sculpture garden', short: 'Sculptures & pools', color: '#c6ade0', description: 'A sculpture in a round pool, and smaller works along the walks.' },
  cinema: { name: 'Rivoli Cinema', label: 'Cinema', short: 'Films & matinees', color: '#ef997e', description: 'A lit marquee, poster cases by the doors and a little ticket booth.' },
  hotel: { name: 'Grand Hotel', label: 'Hotel', short: 'Tower & terrace', color: '#e8c477', description: 'A tall tower with a stepped copper crown, and cafe tables out front.' },
  museum: { name: 'City Museum', label: 'Museum', short: 'Art & architecture', color: '#e1b18b', description: 'A colonnaded hall under a copper dome, with sculptures on its lawns.' },
  station: { name: 'Union Station', label: 'Railway station', short: 'Trains & platforms', color: '#94c9c7', description: 'A vaulted train shed with a clock, and a train waiting at the platform.' },
  library: { name: 'Central Library', label: 'Library', short: 'Books & reading garden', color: '#b5c798', description: 'A glass lantern on the roof, and a hedged reading garden in the grounds.' },
  hospital: { name: 'City Hospital', label: 'Hospital', short: 'Hospital & healing garden', color: '#a4d8d0', description: 'A red cross over a sheltered entrance, and a quiet garden round a pool.' },
  observatory: { name: 'Star Observatory', label: 'Observatory', short: 'Planetarium & stargazing', color: '#a7b5e5', description: 'A copper dome with its telescope out, in a garden laid out like a compass.' },
  music: { name: 'Blue Note Club', label: 'Jazz club', short: 'Live music', color: '#d5a3cb', description: 'Neon, a piano keyboard across the front and gig posters by the door.' },
  sports: { name: 'Athletic Club', label: 'Sports club', short: 'Courts & clubhouse', color: '#b9cf85', description: 'Tennis and basketball courts before a clubhouse, with stands either side.' },
  firehouse: { name: 'Engine House', label: 'Fire station', short: 'Historic fire station', color: '#e99883', description: 'Red engine doors, a hose tower and a heritage fire engine.' },
  park: { name: 'Neighborhood Gardens', label: 'Park', short: 'Lawns, walks & ponds', color: '#aac793', description: 'The city\'s big green: long walks, lawns and groves, usually with a pond.' },
  plaza: { name: 'City Squares', label: 'Fountain square', short: 'Fountain & cafe tables', color: '#dfc6a0', description: 'A fountain in a paved square, with a cafe\'s tables beside it.' },
  postoffice: { name: 'Central Post Office', label: 'Post office', short: 'Letters & parcels', color: '#e6b284', description: 'An envelope crest, roof lights over the sorting hall and a pillar box out front.' },
  bathhouse: { name: 'Mosaic Baths', label: 'Public baths', short: 'Pools & tiled arcade', color: '#90c9c8', description: 'A terracotta vault behind a tiled arcade, and a pool terrace outside.' },
  farmersmarket: { name: 'Harvest Market', label: 'Farmers market', short: 'Stalls & bakery', color: '#dfc68a', description: 'Rows of striped stalls, a bakery kiosk and its coffee tables.' },
  donut: { name: 'Lucky Donut', label: 'Doughnut shop', short: 'Doughnuts & coffee', color: '#e6a2b3', description: 'A giant doughnut on the roof of a pastel diner, and tables outside.' },
  cityhall: { name: 'City Hall', label: 'City Hall', short: 'Civic chambers & clock tower', color: '#d8c59d', description: 'Columns, ceremonial steps, a copper dome and clock tower, and fountains either side.' },
  church: { name: 'Parish Church', label: 'Church', short: 'Nave & steeple', color: '#c9c2a4', description: 'A steep-roofed nave in a green churchyard, its tower and spire over the west door.' },
  campanile: { name: 'The Campanile', label: 'Campanile', short: 'A bell tower in the row', color: '#d9a98a', description: 'A slender bell tower standing in an ordinary row of houses.' },
  gate: { name: 'The Old Gate', label: 'Old city gate', short: 'Arch & towers', color: '#b98f72', description: 'A gate from the old town wall, its archway still open to drive through.' },
  courts: { name: 'The Law Courts', label: 'Law courts', short: 'Courtrooms & a great dome', color: '#d6cbb0', description: 'A columned courthouse with corner pavilions, golden scales over the door and a dome or a stepped pyramid on top.' },
  college: { name: 'University', label: 'University', short: 'Quadrangle & tower', color: '#b9a77f', description: 'College ranges round a grassy court with a cloister behind, the way in through an arch under the tower.' },
  opera: { name: 'The Opera House', label: 'Opera house', short: 'Foyer & stage tower', color: '#cfa98f', description: 'A lit foyer, a round hall under a broad roof and the tall stage house behind, with fountains out front.' },
  powerhouse: { name: 'Power Station', label: 'Power station', short: 'Turbine hall & chimneys', color: '#c98a72', description: 'A brick turbine hall under tall banded chimneys.' },
  gasholder: { name: 'The Gasholder', label: 'Gasholder', short: 'Iron frame & drum', color: '#7fa0a6', description: 'A great round gasholder in a small park of its own.' },
  docktower: { name: 'The Dock Tower', label: 'Dock tower', short: 'Pump house by the water', color: '#c07f63', description: 'The tall tower of an old harbor pump house, near the water.' },
  watertower: { name: 'The Water Tower', label: 'Water tower', short: 'A tank over the roofs', color: '#a9b98f', description: 'A water tower standing between the houses.' },
  windmill: { name: 'The Windmill', label: 'Windmill', short: 'Turning sails & a green', color: '#d8bf8c', description: 'A windmill on a green, its sails turning over the roofs.' },
  pagoda: { name: 'The Garden Pagoda', label: 'Pagoda garden', short: 'Tea house & garden', color: '#d58f7a', description: 'A tiered garden pagoda and tea house among trees.' },
  lookout: { name: 'The Viewing Tower', label: 'Viewing tower', short: 'A gallery over the city', color: '#9fc3cf', description: 'A slender tower with a glazed viewing gallery at the top.' },
  radio: { name: 'Radio House', label: 'Radio house', short: 'Studios & mast', color: '#cf9a86', description: 'Broadcasting studios under a tall lattice mast.' },
  emporium: { name: 'The Department Store', label: 'Department store', short: 'Five floors of windows', color: '#d8b5a0', description: 'A big department store with a tower on its corner.' },
});
export const PLACE_TYPES = Object.keys(CITY_PLACES);
// The kinds that rise over the roofs round them, dealt last onto what the
// other venues left (see tall-sites.js). `home` is their districts, likeliest
// first; `whole` ones have a block to themselves; `likes` is what suits a
// site: a street running up to it (`vista`), a `corner`, `water`, a `park` or
// a `busy` street by it; `again` is the share of cities with a second one.
// (`through`: a way through its block, kept clear behind it as in front)
export const TALL_PLACES = Object.freeze({
  church: { whole: true, home: ['Old town', 'Garden quarter', 'Civic quarter'], likes: { vista: 2.5, park: .6, corner: .2 }, again: .75 },
  campanile: { home: ['Old town', 'Market district', 'Civic quarter'], likes: { vista: 2.5, corner: .8, park: .5 }, again: .5 },
  gate: { whole: true, through: true, home: ['Old town', 'Market district'], likes: { vista: 2, busy: .8 } },
  courts: { whole: true, home: ['Civic quarter', 'Midtown'], likes: { vista: 2, busy: .8, park: .5 } },
  college: { whole: true, home: ['Civic quarter', 'Garden quarter'], likes: { vista: 1.5, park: .8, busy: .4 } },
  opera: { whole: true, home: ['Civic quarter', 'Midtown', 'Downtown', 'Old town'], likes: { busy: 1.2, park: .8, vista: 1 } },
  powerhouse: { whole: true, home: ['Warehouse district', 'Market district'], likes: { water: 1, busy: .6, vista: .8 } },
  gasholder: { whole: true, home: ['Warehouse district', 'Market district'], likes: { park: .8, water: .6 } },
  docktower: { home: ['Warehouse district', 'Market district', 'Civic quarter', 'Garden quarter', 'Old town'], likes: { water: 4, corner: .4 } },
  watertower: { home: ['Market district', 'Civic quarter', 'Warehouse district', 'Old town'], likes: { corner: 1, vista: 1.5, park: .4 }, again: .6 },
  windmill: { whole: true, home: ['Garden quarter', 'Market district', 'Old town', 'Warehouse district'], likes: { water: 1.6, park: 1, vista: 1 } },
  pagoda: { whole: true, home: ['Garden quarter', 'Civic quarter'], likes: { park: 1.6, water: .6 } },
  lookout: { whole: true, home: ['Garden quarter', 'Civic quarter', 'Market district'], likes: { water: 1.2, park: 1.4, vista: 1 } },
  radio: { home: ['Midtown', 'Downtown', 'Civic quarter', 'Market district', 'Warehouse district'], likes: { corner: 1.2, busy: 1 }, again: .3 },
  emporium: { whole: true, home: ['Market district', 'Old town', 'Midtown'], likes: { busy: 2, vista: 1, corner: .5 } },
});
export const LANDMARK_TYPES = PLACE_TYPES.filter(type => type !== 'park' && type !== 'plaza');
// Each kind's variant names. A park or a square goes by its name here; a
// venue's variant picks its brand and its sign (see city-businesses.js), so
// its names here only count its variants.
export const SPACE_NAMES = Object.freeze({
  clock: ['Clocktower Square', 'Bell Court', 'Chime Terrace'], market: ['Market Hall', 'Covered Market', 'Traders Row'],
  garden: ['Botanical Garden', 'Glasshouse Walk', 'Rose Terrace'], depot: ['Tram Depot', 'Carriage Works', 'Rail Sheds'],
  art: ['Sculpture Park', 'Stone Garden', 'Bronze Court'], cinema: ['Art deco picturehouse', 'Neon marquee', 'Boutique screen'],
  hotel: ['Grand entrance', 'Garden terrace', 'Copper crown'], museum: ['Colonnade & forecourt', 'Sculpture court', 'Glass gallery'],
  station: ['Vaulted train shed', 'Station clock', 'Platform canopies'], library: ['Reading garden', 'Lantern hall', 'Quiet court'],
  hospital: ['Healing garden', 'Patient entrance', 'Pale wings'], observatory: ['Copper dome', 'Celestial garden', 'Telescope terrace'],
  music: ['Courtyard stage', 'Piano facade', 'Neon club'], sports: ['Clubhouse courts', 'Grandstand', 'Running track'],
  firehouse: ['Engine doors', 'Hose tower', 'Heritage engine'], park: ['Willow Green', 'Linden Gardens', 'Meadow Park', 'Orchard Walk'],
  plaza: ['Fountain Square', 'Market Square', 'Old Town Square', 'Station Square', 'Harbor Square', 'Jubilee Square'], postoffice: ['Sorting hall', 'Envelope crest', 'Parcel yard'],
  bathhouse: ['Tiled pavilions', 'Turquoise pools', 'Colonnaded terrace'], farmersmarket: ['Produce stalls', 'Flower stands', 'Coffee courtyard'],
  donut: ['Giant donut', 'Pastel diner', 'Coffee terrace'], cityhall: ['Civic chambers'],
  church: ['Weathercock Church', 'Corkscrew Church', 'Three Bells Church'],
  campanile: ['The Campanile', 'Guildsmen\'s Tower', 'Swallow Tower'],
  gate: ['Four Spires Gate', 'Twin Drum Gate', 'The Clock Gate'],
  courts: ['The Law Courts', 'Palace of Justice', 'The Assize Hall'],
  college: ['Crown College', 'Great Tom College', 'Pinnacle College'],
  opera: ['The Grand Opera', 'Lyric Theater', 'The Rotunda Opera'],
  powerhouse: ['Harbor Power Station', 'The Turbine Hall', 'Dynamo Works'],
  gasholder: ['Gasholder Gardens', 'Gasworks Green', 'Gasometer Hall'],
  docktower: ['Old Dock Tower', 'Pumphouse Tower', 'Time Ball Tower'],
  watertower: ['Coppertop Water Tower', 'Tinman Water Tower', 'Goblet Tower'],
  windmill: ['Old Stage Mill', 'Whitecap Mill', 'White Lady Mill'],
  pagoda: ['The Garden Pagoda', 'Tea House Tower', 'Porcelain Pagoda'],
  lookout: ['Harbor View Tower', 'The Crow\'s Nest', 'Tripod Tower'],
  radio: ['Broadcasting House', 'Radio Meridian', 'Longwave Studios'],
  emporium: ['Marlowe\'s', 'The Galleria', 'Halden & Finch'],
});
// Where each kind of venue is at home: the districts that favor it
export const VENUE_DISTRICTS = {
  Downtown: ['hotel', 'cinema', 'museum', 'station', 'music', 'postoffice'],
  Midtown: ['hotel', 'cinema', 'museum', 'station', 'music', 'hospital'],
  'Old town': ['museum', 'market', 'bathhouse', 'donut', 'music', 'postoffice'],
  'Market district': ['market', 'donut', 'cinema', 'postoffice', 'firehouse', 'music', 'hotel'],
  'Civic quarter': ['library', 'museum', 'hospital', 'postoffice', 'firehouse', 'observatory', 'hotel'],
  'Garden quarter': ['observatory', 'sports', 'bathhouse', 'library', 'donut'],
  'Warehouse district': ['depot', 'station', 'market', 'firehouse', 'sports', 'music'],
};
// and the ones out of place in the quiet streets of the Garden quarter
export const NOT_IN_GARDENS = new Set(['music', 'hotel', 'cinema']);
