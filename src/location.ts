const REGION_COUNTRIES: Record<string, string[]> = {
  'europe': [
    'Albania', 'Andorra', 'Austria', 'Belarus', 'Belgium', 'Bosnia and Herzegovina',
    'Bulgaria', 'Croatia', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France',
    'Georgia', 'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy',
    'Kosovo', 'Latvia', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Macedonia',
    'Malta', 'Moldova', 'Monaco', 'Montenegro', 'Netherlands', 'Northern Ireland',
    'Norway', 'Poland', 'Portugal', 'Romania', 'Russia', 'Serbia', 'Slovakia',
    'Slovenia', 'Spain', 'Sweden', 'Switzerland', 'Turkey', 'Ukraine', 'UK',
    'Vatican City', 'Wales',
  ],
  'western europe': [
    'Austria', 'Belgium', 'France', 'Germany', 'Ireland', 'Luxembourg',
    'Monaco', 'Netherlands', 'Switzerland', 'UK',
  ],
  'eastern europe': [
    'Belarus', 'Bulgaria', 'Czechia', 'Hungary', 'Moldova', 'Poland',
    'Romania', 'Russia', 'Slovakia', 'Ukraine',
  ],
  'northern europe': [
    'Denmark', 'Estonia', 'Finland', 'Iceland', 'Ireland', 'Latvia',
    'Lithuania', 'Norway', 'Sweden', 'UK',
  ],
  'southern europe': [
    'Albania', 'Andorra', 'Bosnia and Herzegovina', 'Croatia', 'Greece',
    'Italy', 'Kosovo', 'Malta', 'Macedonia', 'Montenegro', 'Portugal',
    'San Marino', 'Serbia', 'Slovenia', 'Spain', 'Turkey', 'Vatican City',
  ],
  'central europe': [
    'Austria', 'Czechia', 'Germany', 'Hungary', 'Liechtenstein',
    'Poland', 'Slovakia', 'Slovenia', 'Switzerland',
  ],
  'dach': [
    'Germany', 'Austria', 'Switzerland',
  ],
  'emea': [
    // Europe
    'Albania', 'Andorra', 'Austria', 'Belarus', 'Belgium', 'Bosnia and Herzegovina',
    'Bulgaria', 'Croatia', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France',
    'Georgia', 'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy',
    'Kosovo', 'Latvia', 'Lithuania', 'Luxembourg', 'Macedonia', 'Malta',
    'Netherlands', 'Northern Ireland', 'Norway', 'Poland', 'Portugal', 'Romania',
    'Russia', 'Serbia', 'Slovakia', 'Slovenia', 'Spain', 'Sweden', 'Switzerland',
    'Turkey', 'Ukraine', 'UK', 'Wales',
    // Middle East
    'Bahrain', 'Iran', 'Iraq', 'Israel', 'Jordan', 'Kuwait', 'Lebanon',
    'Oman', 'Qatar', 'Saudi Arabia', 'Syria', 'United Arab Emirates', 'Yemen',
    // Africa
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi',
    'Cameroon', 'Cape Verde', 'Central African Republic', 'Chad', 'Comoros',
    'Democratic Republic of the Congo', 'Republic of the Congo', "Côte d'Ivoire",
    'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea', 'Ethiopia', 'Gabon',
    'Gambia', 'Ghana', 'Guinea', 'Guinea-Bissau', 'Ivory Coast', 'Kenya',
    'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali',
    'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger',
    'Nigeria', 'Rwanda', 'Senegal', 'Sierra Leone', 'Somalia', 'South Africa',
    'South Sudan', 'Sudan', 'Swaziland', 'Tanzania', 'Togo', 'Tunisia',
    'Uganda', 'Zambia', 'Zimbabwe',
  ],
  'asia': [
    'Afghanistan', 'Armenia', 'Azerbaijan', 'Bahrain', 'Bangladesh', 'Bhutan',
    'Brunei', 'Cambodia', 'China', 'Cyprus', 'Georgia', 'Hong Kong', 'India',
    'Indonesia', 'Iran', 'Iraq', 'Israel', 'Japan', 'Jordan', 'Kazakhstan',
    'Kuwait', 'Kyrgyzstan', 'Laos', 'Lebanon', 'Malaysia', 'Maldives',
    'Mongolia', 'Myanmar', 'Nepal', 'North Korea', 'Oman', 'Pakistan',
    'Palestine', 'Philippines', 'Qatar', 'Russia', 'Saudi Arabia', 'Singapore',
    'South Korea', 'Sri Lanka', 'Syria', 'Taiwan', 'Tajikistan', 'Thailand',
    'Turkey', 'Turkmenistan', 'United Arab Emirates', 'Uzbekistan', 'Vietnam', 'Yemen',
  ],
  'southeast asia': [
    'Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Malaysia', 'Myanmar',
    'Philippines', 'Singapore', 'Thailand', 'Timor-Leste', 'Vietnam',
  ],
  'east asia': [
    'China', 'Hong Kong', 'Japan', 'Mongolia', 'North Korea', 'South Korea', 'Taiwan',
  ],
  'south asia': [
    'Afghanistan', 'Bangladesh', 'Bhutan', 'India', 'Maldives', 'Nepal', 'Pakistan', 'Sri Lanka',
  ],
  'central asia': [
    'Kazakhstan', 'Kyrgyzstan', 'Tajikistan', 'Turkmenistan', 'Uzbekistan',
  ],
  'middle east': [
    'Bahrain', 'Iran', 'Iraq', 'Israel', 'Jordan', 'Kuwait', 'Lebanon',
    'Oman', 'Qatar', 'Saudi Arabia', 'Syria', 'United Arab Emirates', 'Yemen',
  ],
  'north america': [
    'Canada', 'Mexico', 'USA',
  ],
  'south america': [
    'Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador',
    'Guyana', 'Paraguay', 'Peru', 'Suriname', 'Uruguay', 'Venezuela',
  ],
  'latin america': [
    'Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Costa Rica',
    'Cuba', 'Dominican Republic', 'Ecuador', 'El Salvador', 'Guatemala',
    'Honduras', 'Mexico', 'Nicaragua', 'Panama', 'Paraguay', 'Peru',
    'Puerto Rico', 'Salvador', 'Uruguay', 'Venezuela',
  ],
  'central america': [
    'Belize', 'Costa Rica', 'El Salvador', 'Guatemala', 'Honduras',
    'Nicaragua', 'Panama',
  ],
  'caribbean': [
    'Antigua and Barbuda', 'Bahamas', 'Barbados', 'Cayman Islands', 'Cuba',
    'Dominica', 'Dominican Republic', 'Grenada', 'Haiti', 'Jamaica',
    'Puerto Rico', 'Saint Kitts and Nevis', 'Saint Lucia',
    'Saint Vincent and the Grenadines', 'Trinidad', 'Trinidad and Tobago',
  ],
  'africa': [
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi',
    'Cameroon', 'Cape Verde', 'Central African Republic', 'Chad', 'Comoros',
    'Democratic Republic of the Congo', 'Republic of the Congo', "Côte d'Ivoire",
    'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea', 'Ethiopia', 'Gabon',
    'Gambia', 'Ghana', 'Guinea', 'Guinea-Bissau', 'Ivory Coast', 'Kenya',
    'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali',
    'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger',
    'Nigeria', 'Rwanda', 'São Tomé and Príncipe', 'Senegal', 'Seychelles',
    'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan', 'Sudan',
    'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zambia', 'Zimbabwe',
  ],
  'oceania': [
    'Australia', 'Fiji', 'Kiribati', 'Marshall Islands', 'Micronesia',
    'Nauru', 'New Zealand', 'Palau', 'Papua New Guinea', 'Samoa',
    'Solomon Islands', 'Tonga', 'Tuvalu', 'Vanuatu',
  ],
  'australia': ['Australia', 'New Zealand'],
  'apac': [
    // East Asia
    'China', 'Hong Kong', 'Japan', 'Mongolia', 'South Korea', 'Taiwan',
    // South Asia
    'Bangladesh', 'India', 'Nepal', 'Pakistan', 'Sri Lanka',
    // Southeast Asia
    'Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Malaysia', 'Myanmar',
    'Philippines', 'Singapore', 'Thailand', 'Vietnam',
    // Oceania
    'Australia', 'Fiji', 'New Zealand', 'Papua New Guinea',
  ],
};

const COUNTRY_ALIASES: Record<string, string> = {
  'united kingdom': 'UK',
  'great britain': 'UK',
  'gb': 'UK',
  'england': 'UK',
  'scotland': 'UK',
  'wales': 'UK',
  'northern ireland': 'UK',
  'united states': 'USA',
  'united states of america': 'USA',
  'us': 'USA',
  'america': 'USA',
  'uae': 'United Arab Emirates',
  'czech republic': 'Czechia',
  'korea': 'South Korea',
  'republic of korea': 'South Korea',
  'holland': 'Netherlands',
  'russian federation': 'Russia',
  'türkiye': 'Turkey',
  'iran': 'Iran',
  'viet nam': 'Vietnam',
  'lao pdr': 'Laos',
  'north macedonia': 'Macedonia',
  'eswatini': 'Swaziland',
  'cabo verde': 'Cape Verde',
  'côte d\'ivoire': 'Ivory Coast',
  'ivory coast': 'Ivory Coast',
  'east timor': 'Timor-Leste',
  'syrian arab republic': 'Syria',
  'venezuela': 'Venezuela',
  'moldova': 'Moldova',
};

const REGION_COUNTRY_LOOKUP: Record<string, string[]> = {};

for (const [region, countries] of Object.entries(REGION_COUNTRIES)) {
  REGION_COUNTRY_LOOKUP[region.toLowerCase()] = countries;
}

export function isRegion(value: string): boolean {
  return value.toLowerCase().trim() in REGION_COUNTRY_LOOKUP;
}

export function getCountriesForRegion(value: string): string[] | null {
  const key = value.toLowerCase().trim();
  return REGION_COUNTRY_LOOKUP[key] ?? null;
}

export function resolveCountryAlias(value: string): string {
  const key = value.toLowerCase().trim();
  return COUNTRY_ALIASES[key] ?? value;
}
