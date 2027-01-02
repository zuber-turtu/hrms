/**
 * Verified Unicode PUA codepoints extracted directly from
 * @expo-google-fonts/material-symbols/400Regular/MaterialSymbols_400Regular.ttf.
 *
 * Using direct codepoints avoids Android/iOS OpenType GSUB ligature failures
 * and guarantees every icon renders deterministically as a single vector glyph.
 */
export const MATERIAL_SYMBOL_GLYPHS = {
  // Navigation & Core Modules
  dashboard: '\uE871',
  schedule: '\uE192',
  event_note: '\uE616',
  payments: '\uEF63',
  person: '\uE7FD',
  description: '\uE873',
  apartment: '\uEA40',
  domain: '\uE0AF',
  corporate_fare: '\uF1D0',
  shield: '\uE9E0',
  verified_user: '\uE8E8',

  // Actions & Controls
  add: '\uE145',
  check: '\uE5CA',
  check_circle: '\uE86C',
  close: '\uE14C',
  edit: '\uE150',
  delete: '\uE872',
  search: '\uE8B6',
  refresh: '\uE5D5',
  download: '\uF090',
  photo_camera: '\uE412',
  visibility: '\uE417',
  visibility_off: '\uE8F5',
  arrow_back: '\uE5C4',
  arrow_forward: '\uE5C8',
  chevron_right: '\uE409',

  // Auth & Security
  lock: '\uE88D',
  key: '\uE73C',
  login: '\uEA77',
  logout: '\uE9BA',
  badge: '\uEA67',

  // People & HR Workflows
  group: '\uE7EF',
  groups: '\uF233',
  person_add: '\uE7FE',
  work: '\uE8F9',
  home: '\uE88A',
  coffee: '\uEFEF',
  calendar_today: '\uE935',
  pending_actions: '\uF1BB',
  fact_check: '\uF0C5',
  receipt_long: '\uEF6E',
  layers: '\uE53B',
  pin_drop: '\uE55E',
  my_location: '\uE1B3',
  location_off: '\uE0C7',

  // Communication & Status
  notifications: '\uE7F4',
  call: '\uE0B0',
  mail: '\uE0BE',
  public: '\uE80B',
  error: '\uE000',
  warning: '\uE002',
  info: '\uE88E',
} as const;

export type IconName = keyof typeof MATERIAL_SYMBOL_GLYPHS;
