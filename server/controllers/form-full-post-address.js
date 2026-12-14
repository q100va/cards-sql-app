async function loadPostalReferences(address, transaction) {
  const { District, Locality, Region } = await import('../models/index.js');
  const region = await Region.findOne({
    where: { id: address.regionId },
    attributes: ['shortName'],
    transaction,
  });

  const district = await District.findOne({
    where: { id: address.districtId },
    attributes: ['shortPostName'],
    transaction,
  });

  const locality = await Locality.findOne({
    where: { id: address.localityId },
    attributes: ['shortName'],
    transaction,
  });
  return { region, district, locality };
}

export async function formFullPostAddress(address, transaction, references) {
  const { region, district, locality } = references ?? await loadPostalReferences(address, transaction);
  const shortRegionName = region.shortName;
  const postalDistrictName = district.shortPostName;
  const shortLocalityName = locality.shortName;

  const mainPart =
    shortRegionName +
    (postalDistrictName === shortRegionName
      ? ''
      : `, ${postalDistrictName}`) +
    (shortLocalityName === postalDistrictName
      ? ''
      : `, ${shortLocalityName}`);

  return [
    address.postalCode,
    mainPart,
    address.postalAddressPart,
    address.postalName,
  ]
    .filter(Boolean)
    .join(', ');
}
