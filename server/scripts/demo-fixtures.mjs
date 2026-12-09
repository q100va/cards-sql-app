import { FIRST_OCCASION_YEAR, LAST_OCCASION_YEAR, OCCASION_STATUS, OCCASION_TYPE } from '../../shared/dist/constants/occasions.js';

export const russiaId = 143;

// Each district lists its administrative centre first. Only city-level postal codes
// are reused. Every street, facility and contact is a synthetic fixture.
export const geography = [
  ['Moscow Region', [
    ['Mozhaysky District', '143200', ['Mozhaysk', 'Borodino']],
    ['Ruzsky District', '143100', ['Ruza']],
  ]],
  ['Tver Region', [
    ['Kalyazinsky District', '171573', ['Kalyazin', 'Nerl']],
    ['Kashinsky District', '171640', ['Kashin']],
  ]],
  ['Yaroslavl Region', [
    ['Rostovsky District', '152150', ['Rostov Veliky', 'Semibratovo']],
    ['Uglichsky District', '152610', ['Uglich']],
  ]],
  ['Vladimir Region', [
    ['Suzdalsky District', '601293', ['Suzdal', 'Bogolyubovo']],
    ['Vyaznikovsky District', '601440', ['Vyazniki']],
  ]],
  ['Ryazan Region', [
    ['Pronsky District', '391140', ['Pronsk', 'Novomichurinsk']],
    ['Spassky District', '391050', ['Spassk-Ryazansky']],
  ]],
  ['Novgorod Region', [
    ['Valdaysky District', '175400', ['Valday', 'Yazhelbitsy']],
    ['Borovichsky District', '174411', ['Borovichi']],
  ]],
];

export const facilities = [
  'Silver Birch Care Home', 'Riverside Residential Center', 'Golden Autumn Senior Residence',
  'Peaceful Meadow Nursing Home', 'Willow Garden Care Center', 'Evergreen Assisted Living Center',
  'Quiet Orchard Care Home', 'Bluebell House', 'Linden Court Residence', 'Paper Crane Care Center',
  'North Star Senior Residence', 'Sunlit Grove Care Home',
];

export const organizations = [
  'Creative Hearts Community Center', 'Bright Future School', 'Kindness Workshop',
  'Helping Hands Volunteer Club', 'Friendship Art Studio', 'Lantern Grove School',
  'Rainbow Paper Studio', 'Orchard Road Learning Center', 'Open Book Volunteer Circle', 'Good Neighbors Club',
];

export const staff = [
  ['Coordinator', 'demo-coordinator', 'Irina', 'Lebedeva'],
  ['Manager', 'demo-manager', 'Sergei', 'Morozov'],
  ['Distributor', 'demo-distributor', 'Elena', 'Volkova'],
  ['Dobroru', 'demo-dobroru', 'Dmitry', 'Kozlov'],
];

const firstNames = {
  female: ['Maria', 'Galina', 'Valentina', 'Anna', 'Daria', 'Yelena', 'Tatiana', 'Natalia', 'Svetlana', 'Vera', 'Olga', 'Nina'],
  male: ['Nikolai', 'Alexander', 'Viktor', 'Andrei', 'Pavel', 'Mikhail', 'Oleg', 'Yuri', 'Ivan', 'Vladimir', 'Boris', 'Roman'],
};
const familyNames = ['Ivanov', 'Smirnov', 'Kuznetsov', 'Petrov', 'Sokolov', 'Popov', 'Pavlov', 'Orlov', 'Volkov', 'Semenov', 'Sorokin', 'Fedorov', 'Belov', 'Makarov', 'Gromov'];

export const demoSizes = { seniors: 150, volunteers: 35 };
export const fromCycle = (list, index) => list[index % list.length];
export const day = (date, offset = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset, 12));

export function person(index, gender) {
  const first = firstNames[gender];
  return {
    firstName: fromCycle(first, index),
    lastName: fromCycle(familyNames, Math.floor(index / first.length) + index) + (gender === 'female' ? 'a' : ''),
    patronymic: null,
  };
}

export function contacts(key, phoneIndex, { telegram = [], website = [] } = {}) {
  const phoneNumber = `+1202555${String(100 + phoneIndex).padStart(4, '0')}`;
  return {
    email: [`${key}@cards-demo.example.org`], phoneNumber: [phoneNumber],
    whatsApp: [], telegramNickname: [], telegramId: telegram, telegramPhoneNumber: telegram.length ? [phoneNumber] : [],
    vKontakte: [], instagram: [], facebook: [], website, otherContact: [],
  };
}

export function restriction(reason = null, date = null) {
  return { isRestricted: Boolean(reason), causeOfRestriction: reason, dateOfRestriction: date };
}

export function occasionPlan(today) {
  const currentMonth = today.getUTCMonth();
  const year = today.getUTCFullYear();
  const birthdays = Array.from({ length: 15 }, (_, index) => {
    const offset = index - 12;
    const date = new Date(Date.UTC(year, currentMonth + offset, 1, 12));
    return { offset, date, type: OCCASION_TYPE.BIRTHDAY, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1,
      status: offset < 0 ? OCCASION_STATUS.CLOSED : OCCASION_STATUS.OPEN };
  });
  if (birthdays[0].year < FIRST_OCCASION_YEAR || year + 1 > LAST_OCCASION_YEAR) {
    throw new Error('The seed date is outside the supported occasion calendar.');
  }
  return [
    ...birthdays,
    { date: new Date(Date.UTC(year - 1, 11, 31, 12)), type: OCCASION_TYPE.NEW_YEAR,
      year: year - 1, month: null, status: OCCASION_STATUS.CLOSED },
    { date: new Date(Date.UTC(year + 1, 0, 1, 12)), type: OCCASION_TYPE.NEW_YEAR,
      year: year + 1, month: null, status: OCCASION_STATUS.OPEN },
  ];
}
