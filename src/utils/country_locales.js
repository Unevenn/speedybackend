const mapCountryToLocale = (cc) => {
  const m = {
    AF: 'fa', AX: 'sv', AL: 'sq', DZ: 'ar', AS: 'en', AD: 'ca', AO: 'pt', AI: 'en', AQ: 'en', AG: 'en', AR: 'es', AM: 'hy', AW: 'nl', AU: 'en', AT: 'de', AZ: 'az',
    BS: 'en', BH: 'ar', BD: 'bn', BB: 'en', BY: 'be', BE: 'nl', BZ: 'en', BJ: 'fr', BM: 'en', BT: 'en', BO: 'es', BQ: 'nl', BA: 'bs', BW: 'en', BV: 'no', BR: 'pt', IO: 'en', BN: 'ms', BG: 'bg', BF: 'fr', BI: 'fr',
    KH: 'km', CM: 'fr', CA: 'en', CV: 'pt', KY: 'en', CF: 'fr', TD: 'fr', CL: 'es', CN: 'zh', CX: 'en', CC: 'en', CO: 'es', KM: 'fr', CG: 'fr', CD: 'fr', CK: 'en', CR: 'es', CI: 'fr', HR: 'hr', CU: 'es', CW: 'nl', CY: 'el', CZ: 'cs',
    DK: 'da', DJ: 'fr', DM: 'en', DO: 'es', EC: 'es', EG: 'ar', SV: 'es', GQ: 'es', ER: 'ar', EE: 'et', ET: 'am', FK: 'en', FO: 'da', FJ: 'en', FI: 'fi', FR: 'fr', GF: 'fr', PF: 'fr', TF: 'fr', GA: 'fr', GM: 'en', GE: 'ka', DE: 'de', GH: 'en', GI: 'en', GR: 'el', GL: 'da', GD: 'en', GP: 'fr', GU: 'en', GT: 'es', GG: 'en', GN: 'fr', GW: 'pt', GY: 'en',
    HT: 'fr', HM: 'en', VA: 'it', HN: 'es', HK: 'zh', HU: 'hu', IS: 'is', IN: 'en', ID: 'id', IR: 'fa', IQ: 'ar', IE: 'en', IM: 'en', IL: 'he', IT: 'it', JM: 'en', JP: 'ja', JE: 'en', JO: 'ar', KZ: 'ru', KE: 'en', KI: 'en', KP: 'ko', KR: 'ko', KW: 'ar', KG: 'ky', LA: 'lo', LV: 'lv', LB: 'ar', LS: 'en', LR: 'en', LY: 'ar', LI: 'de', LT: 'lt', LU: 'lb', MO: 'zh', MK: 'mk', MG: 'fr', MW: 'en', MY: 'ms', MV: 'en', ML: 'fr', MT: 'en', MH: 'en', MQ: 'fr', MR: 'ar', MU: 'fr', YT: 'fr',
    MX: 'es', FM: 'en', MD: 'ro', MC: 'fr', MN: 'mn', ME: 'sr', MS: 'en', MA: 'ar', MZ: 'pt', MM: 'my', NA: 'en', NR: 'en', NP: 'ne', NL: 'nl', NC: 'fr', NZ: 'en', NI: 'es', NE: 'fr', NG: 'en', NU: 'en', NF: 'en', MP: 'en', NO: 'no', OM: 'ar', PK: 'ur', PW: 'en', PS: 'ar', PA: 'es', PG: 'en', PY: 'es', PE: 'es', PH: 'tl', PN: 'en', PL: 'pl', PT: 'pt', PR: 'es', QA: 'ar', RE: 'fr', RO: 'ro', RU: 'ru', RW: 'fr', BL: 'fr', SH: 'en', KN: 'en', LC: 'en', MF: 'fr', PM: 'fr', VC: 'en', WS: 'en',
    SM: 'it', ST: 'pt', SA: 'ar', SN: 'fr', RS: 'sr', SC: 'fr', SL: 'en', SG: 'en', SX: 'nl', SK: 'sk', SI: 'sl', SB: 'en', SO: 'so', ZA: 'en', GS: 'en', SS: 'en', ES: 'es', LK: 'ta', SD: 'ar', SR: 'nl', SJ: 'no', SE: 'sv', CH: 'de', SY: 'ar', TW: 'zh', TJ: 'tg', TZ: 'sw', TH: 'th', TL: 'pt', TG: 'fr', TK: 'en', TO: 'en', TT: 'en', TN: 'ar', TR: 'tr', TM: 'ru', TC: 'en', TV: 'en', UG: 'en', UA: 'uk', AE: 'ar', GB: 'en', US: 'en', UM: 'en', UY: 'es', UZ: 'uz', VU: 'en', VE: 'es', VN: 'vi', VG: 'en', VI: 'en', WF: 'fr', EH: 'ar', YE: 'ar', ZM: 'en', ZW: 'en'
  };
  if (!cc) return 'en';
  return m[cc.toUpperCase()] || 'en';
};

module.exports = { mapCountryToLocale };