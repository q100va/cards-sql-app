import { Country, District, Home, HomeAddress, HomeContact, HomeCoordination, HomeOutdatedName, HomeUpdateDate,
  Locality, Partner, PartnerAddress, PartnerContact, PartnerOutdatedName, Region } from '../models/index.js';

export const HOME_DETAILS_INCLUDE = [
  {
    model: HomeContact,
    as: 'contacts',
    attributes: ['id', 'type', 'content', 'isRestricted'],
  },
  {
    model: HomeAddress,
    as: 'addresses',
    attributes: [
      'id',
      'isRestricted',
      'isRecoverable',
      'postalName',
      'postalCode',
      'postalAddressPart',
      'fullPostalAddress',
    ],
    include: [
      {
        model: Country,
        attributes: ['id', 'name'],
      },
      {
        model: Region,
        attributes: ['id', 'shortName'],
      },
      {
        model: District,
        attributes: ['id', 'shortName'],
      },
      {
        model: Locality,
        attributes: ['id', 'shortName'],
      },
    ],
  },
  {
    model: HomeOutdatedName,
    as: 'outdatedNames',
    attributes: ['id', 'officialName'],
  },
  {
    model: HomeCoordination,
    as: 'coordinations',
    attributes: ['id', 'partnerId', 'homeId', 'isRecoverable', 'isRestricted'],
    include: [
      {
        model: Partner,
        as: 'partner',
        attributes: ['firstName', 'patronymic', 'lastName'],
        include: [
          {
            model: PartnerContact,
            as: 'contacts',
            where: { isRestricted: false },
            attributes: ['id', 'type', 'content', 'isRestricted'],
            required: false,
          },
        ],
      },
    ],
  },
  {
    model: HomeUpdateDate,
    as: 'updateDates',
    attributes: ['date'],
    where: { isLatest: true },
    required: false,
  },
];

export const PARTNER_DETAILS_INCLUDE = [
  {
    model: PartnerContact,
    as: 'contacts',
    attributes: ['id', 'type', 'content', 'isRestricted'],
  },
  {
    model: PartnerAddress,
    as: 'addresses',
    attributes: ['id', 'isRestricted'],
    include: [
      { model: Country, attributes: ['id', 'name'] },
      { model: Region, attributes: ['id', 'shortName', 'name'] },
      { model: District, attributes: ['id', 'shortName', 'name'] },
      { model: Locality, attributes: ['id', 'shortName', 'name'] },
    ],
  },
  {
    model: HomeCoordination,
    as: 'coordinations',
    attributes: [
      'id',
      'homeId',
      'partnerId',
      'isRecoverable',
      'isRestricted',
    ],
    include: [
      {
        model: Home,
        as: 'home',
        attributes: ['homeName', 'isRestricted', 'isClose'],
        include: [
          {
            model: HomeAddress,
            as: 'addresses',
            attributes: ['id'],
            where: { isRestricted: false },
            required: false,
            include: [
              {
                model: Region,
                attributes: ['shortName'],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    model: PartnerOutdatedName,
    as: 'outdatedNames',
    attributes: ['id', 'firstName', 'patronymic', 'lastName'],
  },
];
