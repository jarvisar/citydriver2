// The kinds of place a passenger might ask for, and the notebook that records
// the ones the driver has found. `label` is what the notebook calls a kind;
// `name` is only the fallback for a place with no name of its own.
export const CITY_PLACES = Object.freeze({
  clock: { name: 'Clocktower', label: 'Clocktower square', short: 'Paved square', color: '#eac482', description: 'A tall clock tower overlooks a paved square.' },
  market: { name: 'Market', label: 'Market hall', short: 'Outdoor stalls', color: '#ee9a78', description: 'Market stalls line the square outside a vaulted hall.' },
  garden: { name: 'Gardens', label: 'Botanical garden', short: 'Greenhouse & flower beds', color: '#a7cfaa', description: 'Flower beds line the paths around a greenhouse.' },
  depot: { name: 'Tram Depot', label: 'Tram depot', short: 'Trams & workshops', color: '#8fbfce', description: 'Tracks lead out of the workshops, past a tram on a siding.' },
  art: { name: 'Sculpture Park', label: 'Sculpture garden', short: 'Sculptures & pools', color: '#c6ade0', description: 'A sculpture stands in a round pool. Smaller works line the paths.' },
  cinema: { name: 'Rivoli Cinema', label: 'Cinema', short: 'Marquee & ticket booth', color: '#ef997e', description: 'A bright marquee hangs above the ticket booth and movie posters.' },
  hotel: { name: 'Grand Hotel', label: 'Hotel', short: 'Tower & terrace', color: '#e8c477', description: 'A stepped copper roof tops the hotel tower. Cafe tables sit out front.' },
  museum: { name: 'City Museum', label: 'Museum', short: 'Art & architecture', color: '#e1b18b', description: 'Sculptures stand on the lawn outside a hall with columns.' },
  station: { name: 'Union Station', label: 'Railway station', short: 'Trains & platforms', color: '#94c9c7', description: 'A train waits at the station platform.' },
  library: { name: 'Central Library', label: 'Library', short: 'Books & reading garden', color: '#b5c798', description: 'Hedges surround the library\'s reading garden.' },
  hospital: { name: 'City Hospital', label: 'Hospital', short: 'Red cross & garden', color: '#a4d8d0', description: 'A red cross marks the covered entrance. The garden surrounds a pool.' },
  observatory: { name: 'Star Observatory', label: 'Observatory', short: 'Dome & telescope', color: '#a7b5e5', description: 'A telescope extends from a copper dome above a compass-shaped garden.' },
  music: { name: 'Blue Note Club', label: 'Jazz club', short: 'Neon signs & piano keys', color: '#d5a3cb', description: 'Neon lights and piano keys decorate the front. Concert posters hang by the door.' },
  sports: { name: 'Athletic Club', label: 'Sports club', short: 'Courts & clubhouse', color: '#b9cf85', description: 'Stands flank the tennis and basketball courts in front of the clubhouse.' },
  firehouse: { name: 'Engine House', label: 'Fire station', short: 'Vintage fire engine', color: '#e99883', description: 'A fire station with red doors, a hose tower, and a vintage fire engine.' },
  park: { name: 'Neighborhood Gardens', label: 'Park', short: 'Lawns, paths, and ponds', color: '#aac793', description: 'Paths wind through lawns and trees. Most parks have a pond.' },
  plaza: { name: 'City Squares', label: 'Fountain square', short: 'Fountain & cafe tables', color: '#dfc6a0', description: 'Cafe tables sit beside the fountain in a paved square.' },
  postoffice: { name: 'Central Post Office', label: 'Post office', short: 'Envelope & mailbox', color: '#e6b284', description: 'An envelope above the entrance and a mailbox out front mark the post office.' },
  bathhouse: { name: 'Mosaic Baths', label: 'Public baths', short: 'Pools & tiled arches', color: '#90c9c8', description: 'A tiled arcade leads to a vaulted hall with an outdoor pool terrace.' },
  farmersmarket: { name: 'Harvest Market', label: 'Farmers market', short: 'Stalls & bakery', color: '#dfc68a', description: 'Rows of striped stalls surround a bakery stand with outdoor seating.' },
  donut: { name: 'Lucky Donut', label: 'Doughnut shop', short: 'Doughnuts & coffee', color: '#e6a2b3', description: 'A giant doughnut sits on the roof of a pastel diner with outdoor seating.' },
  cityhall: { name: 'City Hall', label: 'City Hall', short: 'Dome & clock tower', color: '#d8c59d', description: 'Fountains flank the steps below the copper dome and clock tower.' },
  church: { name: 'Parish Church', label: 'Church', short: 'Steeple & churchyard', color: '#c9c2a4', description: 'A steeple rises above the entrance to a church with a steep roof.' },
  campanile: { name: 'The Campanile', label: 'Campanile', short: 'Bell tower', color: '#d9a98a', description: 'A tall, narrow bell tower stands between houses.' },
  gate: { name: 'The Old Gate', label: 'Old city gate', short: 'Arch & towers', color: '#b98f72', description: 'Drive through the arch in the old city wall.' },
  courts: { name: 'The Law Courts', label: 'Law courts', short: 'Columns & golden scales', color: '#d6cbb0', description: 'Golden scales hang above the courthouse entrance. Look for a dome or a stepped pyramid on the roof.' },
  college: { name: 'University', label: 'University', short: 'Courtyard & tower', color: '#b9a77f', description: 'An arch under the tower leads to a grassy courtyard surrounded by college buildings.' },
  opera: { name: 'The Opera House', label: 'Opera house', short: 'Lobby & stage tower', color: '#cfa98f', description: 'Fountains stand outside the lobby. A stage tower rises behind the round auditorium.' },
  powerhouse: { name: 'Power Station', label: 'Power station', short: 'Turbine hall & chimneys', color: '#c98a72', description: 'Striped chimneys rise above a brick turbine hall.' },
  gasholder: { name: 'The Gasholder', label: 'Gasholder', short: 'Iron frame & tank', color: '#7fa0a6', description: 'A circular gas storage tank stands in a small park.' },
  docktower: { name: 'The Dock Tower', label: 'Dock tower', short: 'Harbor pump house', color: '#c07f63', description: 'A tall tower marks the old pump house near the harbor.' },
  watertower: { name: 'The Water Tower', label: 'Water tower', short: 'Raised water tank', color: '#a9b98f', description: 'A water tank rises above the surrounding houses.' },
  windmill: { name: 'The Windmill', label: 'Windmill', short: 'Rotating sails', color: '#d8bf8c', description: 'The sails turn above the rooftops beside a grassy field.' },
  pagoda: { name: 'The Garden Pagoda', label: 'Pagoda garden', short: 'Tea house & garden', color: '#d58f7a', description: 'Trees surround a tiered pagoda and a tea house.' },
  lookout: { name: 'The Viewing Tower', label: 'Viewing tower', short: 'Observation deck', color: '#9fc3cf', description: 'A glass observation deck tops a narrow tower.' },
  radio: { name: 'Radio House', label: 'Radio house', short: 'Studios & radio tower', color: '#cf9a86', description: 'A tall radio tower stands above the broadcast studios.' },
  emporium: { name: 'The Department Store', label: 'Department store', short: 'Corner tower', color: '#d8b5a0', description: 'A department store with five floors of windows and a corner tower.' },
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
