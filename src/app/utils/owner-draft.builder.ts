import { FormGroup } from '@angular/forms';
import { seniorPickerTimestamp } from '../services/date-utils.service';
import { nullableDateOnly } from '../../../shared/schemas/senior.schema';
import {
  ConfOwnerDraftByKind,
  RelationPick,
  DraftCommon,
  HomeDraft,
  Kind,
  NonTelegram,
  OwnerByKind,
} from '../interfaces/advanced-model';
import { AddressFilter } from '../interfaces/toponym';
import { completeContact, lightNormalize, normalize } from './owner-ctrls';

// --- Helpers -----------------------------------------------------------------
const get = (form: FormGroup, name: string) => form.get(name)?.value ?? null;

function getBirthDate(form: FormGroup): string | null {
  const value = get(form, 'birthDate');
  // A picker edit yields a Moment. Read its local calendar fields before JSON serialization.
  return nullableDateOnly.parse(value?.toDate?.() ?? value);
}

const getInstitutes = (form: FormGroup) =>
  form.get('institutes')!.getRawValue();

const getIds = (form: FormGroup, ctrlName: string) => {
  const v = form.get(ctrlName)!.getRawValue();
  if (v === null) return v;
  return v.map((c: RelationPick) => c.id);
};
const getId = (form: FormGroup, ctrlName: string) => {
  const v = form.get(ctrlName)!.getRawValue();
  if (v === null) return v;
  return v.id;
};

function first<T>(arr?: T[] | null): T | null {
  return arr?.length ? arr[0] : null;
}

const getAddress = (address: AddressFilter) => ({
  countryId: first(address.countries),
  regionId: first(address.regions),
  districtId: first(address.districts),
  localityId: first(address.localities),
});

const getHomeAddress = (address: AddressFilter): HomeDraft['draftAddress'] => ({
  countryId: address.countries[0],
  regionId: address.regions[0],
  districtId: address.districts[0],
  localityId: address.localities[0],
});

function getContacts(form: FormGroup, contactTypes: NonTelegram[]) {
  const draftContacts = {} as Record<NonTelegram, string[]>;
  for (const type of contactTypes) {
    const ctrl = form.get(type);
    const raw =
      (ctrl as { getRawValue?: () => unknown })?.getRawValue?.() ??
      ctrl?.value ??
      [];
    const arr = Array.isArray(raw) ? raw : [];
    draftContacts[type] = arr
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
      .map((v) => completeContact(v, type));
  }
  return draftContacts;
}

function mergeDraft<K extends Kind>(
  base: DraftCommon,
  extras: ExtrasByKind[K],
): ConfOwnerDraftByKind[K] {
  return { ...base, ...extras } as ConfOwnerDraftByKind[K];
}

// --- Per-kind config ---------------------------------
type ExtrasByKind = {
  [K in Kind]: Omit<ConfOwnerDraftByKind[K], keyof DraftCommon>;
};

type BuildExtrasFn<K extends Kind> = (
  form: FormGroup,
  userId: number,
  existing: OwnerByKind<K> | null,
  address: AddressFilter,
  contactTypes: NonTelegram[],
  now: Date,
) => ExtrasByKind[K];

type BuildExtrasMap = {
  [K in Kind]: BuildExtrasFn<K>;
};

const BUILD_EXTRAS: BuildExtrasMap = {
  user: (form, _userId, _existing, address, contactTypes) => ({
    firstName: normalize(get(form, 'firstName')),
    patronymic: normalize(get(form, 'patronymic')),
    lastName: normalize(get(form, 'lastName')),
    userName: normalize(get(form, 'userName')),
    password: get(form, 'password'),
    roleId: get(form, 'roleId'),
    draftAddress: getAddress(address),
    draftContacts: getContacts(form, contactTypes),
  }),

  partner: (form, _userId, _existing, address, contactTypes) => ({
    firstName: normalize(get(form, 'firstName')),
    patronymic: normalize(get(form, 'patronymic')),
    lastName: normalize(get(form, 'lastName')),
    affiliation: get(form, 'affiliation'),
    position: lightNormalize(get(form, 'position')),
    draftCoordinations: getIds(form, 'coordinations'),
    draftAddress: getAddress(address),
    draftContacts: getContacts(form, contactTypes),
  }),

  volunteer: (form, userId, _existing, address, contactTypes) => ({
    firstName: normalize(get(form, 'firstName')),
    patronymic: normalize(get(form, 'patronymic')),
    lastName: normalize(get(form, 'lastName')),
    draftSubscriptions: get(form, 'subscription') ? [userId] : [],
    draftCooperations: [],
    draftInstitutes: getInstitutes(form),
    draftAddress: getAddress(address),
    draftContacts: getContacts(form, contactTypes),
  }),

  home: (form, _userId, existing, address, contactTypes, now) => ({
    homeName: normalize(get(form, 'homeName')),
    officialName: normalize(get(form, 'officialName')),
    postalName: normalize(get(form, 'postalName')),
    draftCoordinations: getIds(form, 'coordinations'),
    infoNote: lightNormalize(get(form, 'infoNote')),
    noAddress: !!get(form, 'noAddress'),
    specialHome: !!get(form, 'specialHome'),
    acceptableForSchool: !!get(form, 'acceptableForSchool'),
    postalCode: normalize(get(form, 'postalCode')),
    postalAddressPart: normalize(get(form, 'postalAddressPart')),
    isClose: !!get(form, 'isClose'),
    dateOfClose: get(form, 'isClose')
      ? existing?.isClose
        ? (existing?.dateOfClose ?? now)
        : now
      : null,
    draftAddress: getHomeAddress(address),
    draftContacts: getContacts(form, contactTypes),
  }),

  senior: (form, _userId, existing) => ({
    firstName: normalize(get(form, 'firstName')),
    patronymic: normalize(get(form, 'patronymic')),
    lastName: normalize(get(form, 'lastName')),
    birthDate: getBirthDate(form),
    confirmedFirstName: get(form, 'confirmedFirstName'),
    confirmedPatronymic: get(form, 'confirmedPatronymic'),
    confirmedLastName: get(form, 'confirmedLastName'),
    confirmedBirthDate: get(form, 'confirmedBirthDate'),
    gender: get(form, 'gender'),
    infoNote: lightNormalize(get(form, 'infoNote')),
    photoLink: lightNormalize(get(form, 'photoLink')),
    dateOfConsent: get(form, 'dateOfConsent'),
    personalNoAddr: !!get(form, 'personalNoAddr'),
    kindergarten: lightNormalize(get(form, 'kindergarten')),
    teacher: lightNormalize(get(form, 'teacher')),
    veteran: lightNormalize(get(form, 'veteran')),
    childOfWar: lightNormalize(get(form, 'childOfWar')),
    profession: lightNormalize(get(form, 'profession')),
    honoraryStatus: lightNormalize(get(form, 'honoraryStatus')),
    interests: lightNormalize(get(form, 'interests')),
    orthodoxBeliever: lightNormalize(get(form, 'orthodoxBeliever')),
    dateOfStart: seniorPickerTimestamp(get(form, 'dateOfStart'), existing?.dateOfStart),
    dateOfExit: seniorPickerTimestamp(get(form, 'dateOfExit'), existing?.dateOfExit),
    homeId: getId(form, 'nursingHome'),
    spouseId: getId(form, 'spouse'),
  }),
};

// --- Restriction config -------------------------------------------------------

type RestParams = Pick<
  DraftCommon,
  'isRestricted' | 'causeOfRestriction' | 'dateOfRestriction'
>;

function getRestParams<
  T extends { isRestricted?: boolean; dateOfRestriction?: Date | null },
>(form: FormGroup, existing: T | null, now: Date): RestParams {
  const isRestricted = !!get(form, 'isRestricted');
  return {
    isRestricted,
    causeOfRestriction: isRestricted
      ? (get(form, 'causeOfRestriction') as string | null)
      : null,
    dateOfRestriction: isRestricted
      ? existing?.isRestricted
        ? (existing?.dateOfRestriction ?? now)
        : now
      : null,
  };
}

// --- Unified builder ---------------------------------------------------------
export function buildDraft<K extends Kind>(
  kind: K,
  form: FormGroup,
  address: AddressFilter,
  contactTypes: NonTelegram[],
  existing: OwnerByKind<K> | null,
  userId: number,
): ConfOwnerDraftByKind[K] {
  const now = new Date();

  const rest = getRestParams(form, existing, now);
  const base: DraftCommon = {
    id: existing?.id ?? null,
    comment: lightNormalize(get(form, 'comment')),
    ...rest,
  };

  const extras = BUILD_EXTRAS[kind](
    form,
    userId,
    existing,
    address,
    contactTypes,
    now,
  );

  return mergeDraft(base, extras);

}
