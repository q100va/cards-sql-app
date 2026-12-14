# Phase 9C.2a — Homes Import source remediation and validation

Authoritative file `C:\Users\Owner\Downloads\houses_contacts_iof.json` · 1,233,864 bytes

Validated SHA-256 `57da35ecd0b32f76872c58431fe60b0a4f10eec15b3619208319532e55349769`

The file at this path changed between reads and differs from the Phase 9C.2 snapshot (`97ab32b5d7b07b44b120b1e0289511b7c9d30ada52355b003d4befb0952c97d9`). The figures below apply to the exact checksum above. The import work read the source without editing it.

| Population or result | Count |
| --- | ---: |
| Source records | 537 |
| Excluded by home name | 4 |
| Eligible for source validation | 533 |
| Active / restricted among eligible homes | 343 / 190 |
| Homes passing source checks individually | 509 |
| Homes with blocking issues | 24 |
| Blocking issues / warnings | 24 / 139 |
| Independently usable postal drafts | 533 |

Excluded homes `ВИШНЕВКА`, `НОВЫЙ_СВЕТ`, `ПЕЛАГЕЕВКА`, `СТРЕЛКОВОЕ`. The batch remains ineligible for persistence while any source error remains.

## Metadata and contact compatibility

- The recognized ignored fields are `__v`, `address`, `adminComment`, `dateLastUpdateClone`, `isDisabled`, `note`, `officialAddress`, `officialWebsite`. The importer reads the authoritative website from `website`. Ignored metadata produces zero issues.
- The HomeContact model and shared schemas support Instagram. The 1 populated field in this snapshot maps to an active `instagram` contact.
- All 48 of 48 websites with internationalized top-level domains pass. Import and ordinary Home create/edit validation use the same website policy. It verifies DNS labels, converts valid internationalized hostnames to ASCII and rejects malformed Punycode and unsafe authority syntax. Existing email rules still apply. [Website policy](../shared/schemas/website-url.ts) · [WHATWG URL Standard](https://url.spec.whatwg.org/#idna)
- The validator found 0 invalid or incompatible contact entries in this snapshot. Formatted postal address length remains a geographic resolution check.

## Homes with blocking issues

| Issue code and field | Category or reason | Homes |
| --- | --- | --- |
| `HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME` · `nameContact` | The two-component name fits the field layout, but the second component falls outside the approved patronymic and surname rules. Needs a reviewed classification. | `ВЕЛИКИЕ_ЛУКИ`, `ВОЛГОГРАД_ВОСТОЧНАЯ`, `МАМОНТОВО`, `МОСКВА_ПАРКОВАЯ`, `НЕБОЛЧИ`, `ТОМАРИ`, `ЦЕЛИННОЕ` |
| `HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY` · `nameContact` | Source evidence is insufficient to link the candidates. See group membership below. | `АНДРЕЕВСКИЙ`, `БЕГИЧЕВСКИЙ`, `БОЛЬШИЕ_ЗЕЛЕНЫЕ_ЛУГА`, `БОЛЬШОЕ_КАРПОВО`, `БУРЕГИ`, `ВОРОНЦОВО`, `ЗАБОРОВЬЕ`, `ЛЮДКОВО`, `МОСАЛЬСК`, `НИКИТИНКА`, `ПАКАЛИ`, `ПОДБОРОВКА`, `СУХОВЕРХОВО`, `ТОВАРКОВСКИЙ_ДИПИ`, `ТОВАРКОВСКИЙ_ПНИ`, `ХВОЙНЫЙ`, `ЧЕРМЕНИНО` |

Unclassified second components indicate a parser coverage limit and require a reviewed classification. Incomplete identity evidence requires a partner identity decision. The report omits actual names of people and contact values.

## Partner identity conflict groups

Membership is diagnostic only. A group can yield a blocking identity issue or a warning for divergent positions. Phase 9C.4 resolves matches.

| Group | Severity | Reason | Home and source slot |
| --- | --- | --- | --- |
| 1 | Warning | Matching names and candidate evidence have different mapped positions or affiliations. Review the position in Phase 9C.4. | `РУБЦОВСК` · slot 1, `САРАТОВ_КЛОЧКОВА` · slot 1 |
| 2 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `ЛЮДКОВО` · slot 1, `МОСАЛЬСК` · slot 1 |
| 3 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `СУХОВЕРХОВО` · slot 1, `ЧЕРМЕНИНО` · slot 1 |
| 4 | Warning | Matching names and candidate evidence have different mapped positions or affiliations. Review the position in Phase 9C.4. | `АРМАВИР` · slot 1, `СТЕБЛИЦКИЙ` · slot 1, `БАКЛАНОВСКАЯ` · slot 1 |
| 5 | Warning | Matching names and candidate evidence have different mapped positions or affiliations. Review the position in Phase 9C.4. | `КРАСНОЯРСК` · slot 1, `КРАСНОЯРСК_КУРЧАТОВА` · slot 1 |
| 6 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `ПАКАЛИ` · slot 1, `БОЛЬШИЕ_ЗЕЛЕНЫЕ_ЛУГА` · slot 1 |
| 7 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `БОЛЬШОЕ_КАРПОВО` · slot 1, `НИКИТИНКА` · slot 1 |
| 8 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `БУРЕГИ` · slot 1, `ПОДБОРОВКА` · slot 1 |
| 9 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `АНДРЕЕВСКИЙ` · slot 1, `ХВОЙНЫЙ` · slot 1 |
| 10 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `ВОРОНЦОВО` · slot 1, `ЗАБОРОВЬЕ` · slot 1 |
| 11 | Error | Repeated candidate evidence accompanies a name without a confirmed surname or with initials in required identity components. Review the members before linking. | `БЕГИЧЕВСКИЙ` · slot 1, `ТОВАРКОВСКИЙ_ДИПИ` · slot 1, `ТОВАРКОВСКИЙ_ПНИ` · slot 1 |

## Dates and warnings

Every eligible home has a usable update date. The four homes that had only epoch dates in the Phase 9C.2 snapshot now have usable dates.

Normalization omits the epochs in 129 homes. After combining both update fields and removing 101 repeated usable timestamps within their homes, 3,523 usable update timestamps remain.

| Issue code and field | Homes |
| --- | --- |
| `HOMES_IMPORT.EPOCH_SENTINEL` · `datesOfUpdates[]` | `АЛЕШЕНКА`, `АЛНАШИ`, `АНЖЕРО-СУДЖЕНСК`, `АРБУЗОВО`, `АТАМАНОВКА`, `БАКЛАНОВСКАЯ`, `БЕЛОГОРСК`, `БЕЛОЕ_ОЗЕРО`, `БЛАГОВЕЩЕНСК_ЧАЙКОВСКОГО`, `БОГРАД`, `БОЛОТНОЕ`, `БОЛХОВ`, `БОЛЬШОЙ_КАРЛЫГАН`, `БОР_КОММУНИСТИЧЕСКАЯ`, `БОРИСОГЛЕБСК`, `БОЯДЫ`, `БУХИНИНО`, `ВАРАКСИНО`, `ВЕЛИКИЙ_НОВГОРОД_БЕРЕГОВАЯ`, `ВЛАДИМИР_ЧАПАЕВА`, `ВОЗНЕСЕНЬЕ`, `ВОЛГОГРАД_СТРОИТЕЛЬНАЯ`, `ВОЛОГДА`, `ВОРГА`, `ВЯЗНИКИ`, `ГОДЖУР`, `ГРЯЗОВЕЦ`, `ДАЛМАТОВО`, `ДАЛЬНЕГОРСК`, `ДИМИТРОВГРАД`, `ДМИТРИЕВКА`, `ДРЮЦК`, `ДУБАСОВО`, `ДУГИНО`, `ЕВПАТОРИЯ`, `ЕЛАТЬМА`, `ЕМВА`, `ЕРШИЧИ`, `ЗЕЛЕНЫЙ`, `ИГНАТОВСКОЕ`, `ИЗДЕШКОВО`, `ИЛОВКА`, `ИНОЗЕМЦЕВО`, `ИНСАР`, `ИСАКОГОРКА`, `ЙОШКАР-ОЛА`, `КАЛИНИНО`, `КИМРЫ`, `КИРОВ`, `КЛЕМЕНТЬЕВО`, `КРАСНАЯ_ДУБРАВА`, `КРАСНАЯ_ДУБРАВА_ДЕТИ`, `КРАСНЫЙ_ХОЛМ`, `КУНИБ`, `ЛАКИНСК`, `ЛЕВОКУМСКОЕ`, `ЛЕСОДАЧА`, `МЕДВЕДОВСКАЯ`, `МОНТАЖНЫЙ`, `МОСКВА_ПАРКОВАЯ`, `МОЩИНКИ`, `МУРМАНСК_СТАРОСТИНА`, `НАВОЛОКИ`, `НАГОРНОЕ`, `НИКОЛО-ЖУПАНЬ`, `НИКОЛЬСКОЕ`, `НОВИНКИ`, `НОВОАЛЕКСАНДРОВКА`, `НОВОСИБИРСК_ПОРЯДКОВЫЙ`, `НОВОУЛЬЯНОВСК`, `ОВЧАГИНО`, `ОРЛОВО`, `ПЕКТУБАЕВО`, `ПЕНЗА`, `ПЕРВОМАЙСКИЙ_СОТРУДНИКИ`, `ПЛАСТУН`, `ПОБЕДА`, `ПОДБЕРЕЗЬЕ`, `ПРУДНОЕ`, `ПУЧЕЖ`, `ПЯТИМОРСК`, `РУБЦОВО`, `РУССКАЯ_ГВОЗДЕВКА`, `РЯЖСК`, `САЛАВАТ`, `САЛЬСК`, `САМОЛЮБОВО`, `САНКТ-ПЕТЕРБУРГ`, `САРАНСК`, `СВЕТЛОГОРСК`, `СЕЛЕЗНИ`, `СЕРОВ`, `СЛАНЦЫ`, `СНЕЖНЫЙ`, `СПАССК-ДАЛЬНИЙ`, `СТАРОБАИШЕВО`, `СТЕБЛИЦКИЙ`, `СУЗДАЛЬ`, `СУРОВИКИНО`, `СУРСК`, `СУФЛЯНОВО`, `ТАИР`, `ТАРА`, `ТИМАШЕВСК`, `ТОРХОВО`, `ТРУБНЫЙ`, `УЛАН-УДЭ`, `УЛЬЯНКОВО`, `УЛЬЯНОВСК`, `УРАЗОВО`, `УСТЬ-БУЗУЛУКСКАЯ`, `ЦЕНТРАЛЬНАЯ_УСАДЬБА`, `ЧАМЛЫКСКАЯ`, `ЧЕЛЯБИНСК_КРАСНОДОНСКАЯ`, `ЧЕРНОГОЛОВКА`, `ЧИСТОПОЛЬ`, `ЧИТА_ТРУДА`, `ЧКАЛОВСКОЕ`, `ЧУРИЛОВО`, `ШЕБЕКИНО`, `ШИРИНГУШИ`, `ШИРШИНСКИЙ`, `ЩИГРЫ`, `ЭЛИСТА`, `ЮРГА`, `ЯНИКОЙ`, `ЯСНАЯ`, `ЯСНАЯ_ПОЛЯНА`, `ЯСНОГОРСК` |
| `HOMES_IMPORT.DUPLICATE_CONTACT` · `partnerPhoneNumber[]` | `БОЛЬШИЕ_БЕРЕЗНИКИ`, `КОЗЛОВКА`, `КОМСОМОЛЬСКИЙ` |
| `HOMES_IMPORT.CONFLICTING_PARTNER_POSITION` · `nameContact` | `АРМАВИР`, `БАКЛАНОВСКАЯ`, `КРАСНОЯРСК`, `КРАСНОЯРСК_КУРЧАТОВА`, `РУБЦОВСК`, `САРАТОВ_КЛОЧКОВА`, `СТЕБЛИЦКИЙ` |

## Verification

- Shared TypeScript compilation passed. The full server unit suite passed all 597 tests across 50 suites, including Homes Import, Users Import and website/contact regressions.
- Chrome Headless passed all 17 focused Angular tests covering website controls, Home Details and the shared details validation mode. The broader run passed 29 of 31 tests. Both diagnostic-toast failures reproduced on an isolated copy of HEAD and show `ERRORS.UNKNOWN` where the tests expect `ERRORS.INVALID_SCHEMA`.

## Implementation files

| Area | Changed files |
| --- | --- |
| Import | [Source contract and diagnostics](../shared/schemas/homes-import.schema.ts), [contact normalization](../shared/import/homes-import-contacts.ts), [partner name parsing](../shared/import/homes-import-partners.ts) and their compiled outputs. |
| Shared website validation | [Website policy](../shared/schemas/website-url.ts), [common](../shared/schemas/common.schema.ts), [Home](../shared/schemas/home.schema.ts), [Partner](../shared/schemas/partner.schema.ts), [User](../shared/schemas/user.schema.ts), [Volunteer](../shared/schemas/volunteer.schema.ts) schemas, their compiled outputs and the [Sequelize validator](../server/models/contact-validation.js). |
| Tests | [Homes Import](../server/tests/unit/homes-import.unit.test.js), [website and contact validators](../server/tests/unit/website-contact-validation.unit.test.js), and [Angular website controls](../src/app/utils/website-validation.spec.ts). |
| Documentation | [Architecture specification](phase9c-homes-partners-import-plan.md) and this report. |

Phase 9C.3 can use the internal postal drafts for read-only reference resolution after review. Final database-backed partner identity resolution remains in Phase 9C.4.
