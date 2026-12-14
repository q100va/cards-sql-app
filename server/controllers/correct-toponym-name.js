import CustomError from "../shared/customError.js";

const ADDRESS_TYPES = {
  districts: [
    {
      name: "городской округ город-курорт",
      shortName: "г.о. город-курорт",
      re: /(?<![\p{L}\p{N}-])городской округ города?-курорта?(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "городской округ город",
      shortName: "г.о. город",
      re: /(?<![\p{L}\p{N}-])городской округ города?(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "городской округ",
      shortName: "г.о.",
      re: /(?<![\p{L}\p{N}-])городской округ(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "муниципальный район",
      shortName: "м.р-н",
      re: /(?<![\p{L}\p{N}-])муниципальный район(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "район",
      shortName: "р-н",
      re: /(?<![\p{L}\p{N}-])район(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "муниципальный округ",
      shortName: "м.о.",
      re: /(?<![\p{L}\p{N}-])муниципальный округ(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "муниципальное образование город",
      shortName: "м.о. город",
      re: /(?<![\p{L}\p{N}-])муниципальное образование города?(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "муниципальное образование",
      shortName: "м.о.",
      re: /(?<![\p{L}\p{N}-])муниципальное образование(?![\p{L}\p{N}-])/iu,
    },
    {
      name: "город",
      shortName: "г.",
      re: /(?<![\p{L}\p{N}-])город(?![\p{L}\p{N}-])/iu,
    },
  ],

  localities: [
    {
      name: "город",
      shortName: "г.",
    },
    {
      name: "деревня",
      shortName: "д.",
    },
    {
      name: "село",
      shortName: "с.",
    },
    {
      name: "пгт",
      shortName: "пгт",
    },
    {
      name: "рабочий поселок",
      shortName: "рп",
    },
    {
      name: "городской поселок",
      shortName: "гп",
    },
    {
      name: "дачный поселок",
      shortName: "дп",
    },
    {
      name: "городской поселок",
      shortName: "гп",
    },
    {
      name: "поселок станции",
      shortName: "п.ст.",
    },
    {
      name: "курортный поселок",
      shortName: "кп",
    },
    {
      name: "поселок совхоза",
      shortName: "п. свх.",
    },
    {
      name: "поселок",
      shortName: "п.",
    },
    {
      name: "хутор",
      shortName: "х.",
    },
    {
      name: "слобода",
      shortName: "сл.",
    },
    {
      name: "слободка",
      shortName: "сл.",
    },
    {
      name: "местечко",
      shortName: "м.",
    },
    {
      name: "аул",
      shortName: "аул",
    },
    {
      name: "станица",
      shortName: "ст-ца",
    },
    {
      name: "поселок ж.д. станции",
      shortName: "п. ж/д ст.",
    },
    {
      name: "деревня ж.д. станции",
      shortName: "д. ж/д ст.",
    },
    {
      name: "деревня станция",
      shortName: "д. станция",
    },
    {
      name: "посeлок при ж.д. станции",
      shortName: "п/ст.",
    },
    {
      name: "поселок ж.д. разъезда",
      shortName: "п. ж/д рзд.",
    },
    {
      name: "поселок разъезда",
      shortName: "п. рзд.",
    },
    {
      name: "разъезд",
      shortName: "рзд",
    },
    {
      name: "станция",
      shortName: "ст.",
    },
    {
      name: "ж.д. станция",
      shortName: "ж/д ст.",
    },
    {
      name: "ж.д. разъезд",
      shortName: "ж/д рзд.",
    },
    {
      name: "ж.д. блокпост",
      shortName: "ж/д пост",
    },
    {
      name: "ж.д. пост",
      shortName: "ж/д пост",
    },
    {
      name: "ж.д. будка",
      shortName: "ж/д будка",
    },
    {
      name: "ж.д. казарма",
      shortName: "ж/д казарм.",
    },
    {
      name: "ж.д. платформа",
      shortName: "ж/д платф.",
    },
    {
      name: "ж.д. площадка",
      shortName: "ж/д пл-ка",
    },
    {
      name: "ж.д. остановочный пункт",
      shortName: "ж/д о.п.",
    },
    {
      name: "ж.д. путевой пост",
      shortName: "ж/д п.п.",
    },
    {
      name: "станция ж.д. комбинат",
      shortName: "ст. ж/д комбинат",
    },
    {
      name: "населенный пункт",
      shortName: "нп",
    },
    {
      name: "выселок",
      shortName: "высел.",
    },
    {
      name: "выселки",
      shortName: "высел.",
    },
    {
      name: "улус",
      shortName: "у.",
    },
    {
      name: "погост",
      shortName: "погост",
    },
    {
      name: "кордон",
      shortName: "кордон",
    },
    {
      name: "починок",
      shortName: "починок",
    },
    {
      name: "заимка",
      shortName: "заимка",
    },
    {
      name: "территория",
      shortName: "тер.",
    },
    {
      name: "арбан",
      shortName: "арбан",
    },
        {
      name: "аал",
      shortName: "аал",
    },
  ],
};

function normalizeName(value) {
  return value
    ?.replaceAll("ё", "е")
    .replaceAll("Ё", "Е")
    .trim();
}

export { normalizeName as normalizeToponymName };

function normalizeType(value) {
  return normalizeName(value)
    ?.toLowerCase();
}

export function correctCountryName(rowName) {
  return {
    name: normalizeName(rowName),
  };
}

export function correctRegionName(
  rowName,
  rowShortName,
) {
  return {
    name: normalizeName(rowName),
    shortName: normalizeName(rowShortName),
  };
}

export function correctDistrictName(
  rowName,
  rowPostName = null,
  rowPostNameType = null,
) {
  const normalizedName =
    normalizeName(rowName);

  const normalizedPostName =
    normalizeName(rowPostName);

  const normalizedPostNameType =
    normalizeType(rowPostNameType);

  const addressTypes =
    ADDRESS_TYPES.districts;

  let name;
  let shortName;

  for (const addressType of addressTypes) {
    if (addressType.re.test(normalizedName)) {
      name =
        `${normalizedName
          .replace(addressType.re, "")
          .trim()} ${addressType.name}`;

      shortName =
        normalizedName.replace(
          addressType.re,
          addressType.shortName,
        );

      break;
    }
  }

  if (!name || !shortName) {
    throw new CustomError(
      'ERRORS.TOPONYM.INVALID_TYPE',
      422,
      {
        name: normalizedName,
      },
    );
  }

  let postName;
  let shortPostName;

  if (
    normalizedPostName &&
    normalizedPostNameType
  ) {
    const postData =
      normalizedPostNameType === "район"
        ? correctDistrictName(
          normalizedName,
        )
        : correctLocalityName(
          normalizedPostName,
          normalizedPostNameType,
        );

    postName =
      postData.name;

    shortPostName =
      postData.shortName;
  }

  return {
    name,
    shortName,
    postName,
    shortPostName,
  };
}

export function correctLocalityName(
  rowName,
  type,
  district = null,
) {
  const normalizedName =
    normalizeName(rowName);

  let normalizedType =
    normalizeType(type);

  if (
    normalizedType ===
    "поселок городского типа" ||
    normalizedType ===
    "пгт (рабочий поселок)"
  ) {
    normalizedType = "пгт";
  }

  const addressType =
    ADDRESS_TYPES.localities.find(
      (item) =>
        item.name === normalizedType,
    );

  if (!addressType) {
    throw new CustomError(
      'ERRORS.TOPONYM.INVALID_TYPE',
      422,
      {
        name:
          `${normalizedName} ${normalizedType}`,
      },
    );
  }

  const districtFullName =
    district
      ? correctDistrictName(
        district,
      ).name
      : null;

  return {
    name:
      `${normalizedName} ${addressType.name}`,

    shortName:
      `${addressType.shortName} ${normalizedName}`,

    districtFullName,
  };
}

/**************************************************************/

/*
п. ж/д рзд. - поселок ж/д разъезда
г. — город;
пгт — посёлок городского типа;
рп — рабочий посёлок;
кп — курортный посёлок;
к. — кишлак;
дп — дачный посёлок (дачный поселковый совет);
п. — посёлок сельского типа;
нп — населённый пункт;
п.ст. — посёлок при станции (посёлок станции);
ж/д ст. — железнодорожная станция;
ж/д будка — железнодорожная будка;
ж/д казарма — железнодорожная казарма;
ж/д платформа — железнодорожная платформа;
ж/д рзд — железнодорожный разъезд;
ж/д остановочный пункт — железнодорожный остановочный пункт;
ж/д путевой пост — железнодорожный путевой пост;
ж/д блокпост — железнодорожный блокпост;
с. — село;
м. — местечко;
д. — деревня;
сл. — слобода;
ст. — станция;
ст-ца — станица;
х. — хутор;
у. — улус;
рзд — разъезд;
клх — колхоз (коллективное хозяйство);
свх — совхоз (советское хозяйство);*/
