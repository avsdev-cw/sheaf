// mdflavors.js: the Markdown flavours Sheaf can render, and the extensions
// each one switches on.

const GITHUB_FEATURES = [
  'tables',
  'strike',
  'tasks',
  'autolink',
  'headingIds',
  'alerts',
];

const EXTENDED_FEATURES = [
  ...GITHUB_FEATURES,
  'footnotes',
  'deflist',
  'sub',
  'sup',
  'mark',
  'ins',
  'abbr',
  'emoji',
  'frontmatter',
  'toc',
];

/**
 * The available flavours, keyed by the id stored in settings. `features` is
 * the list of extension flags that are on for the flavour.
 */
export const FLAVORS = {
  commonmark: {
    label: 'CommonMark',
    features: [],
  },
  tables: {
    label: 'CommonMark + Tables',
    features: ['tables'],
  },
  gfm: {
    label: 'GitHub Flavored',
    features: GITHUB_FEATURES,
  },
  extended: {
    label: 'Extended',
    features: EXTENDED_FEATURES,
  },
};

export const DEFAULT_FLAVOR = 'gfm';

/** Turns a flavour id into feature flags, e.g. `{ tables: true }`. */
export function featuresFor(flavorId) {
  const flavor = FLAVORS[flavorId] || FLAVORS[DEFAULT_FLAVOR];

  return Object.fromEntries(flavor.features.map((name) => [name, true]));
}

/** Emoji shortcodes understood by the Extended flavour. */
export const EMOJI = {
  smile: '😄',
  grin: '😁',
  joy: '😂',
  wink: '😉',
  blush: '😊',
  heart: '❤️',
  broken_heart: '💔',
  thumbsup: '👍',
  '+1': '👍',
  thumbsdown: '👎',
  '-1': '👎',
  clap: '👏',
  pray: '🙏',
  tada: '🎉',
  rocket: '🚀',
  fire: '🔥',
  star: '⭐',
  sparkles: '✨',
  eyes: '👀',
  thinking: '🤔',
  cry: '😢',
  sob: '😭',
  laughing: '😆',
  sunglasses: '😎',
  ok_hand: '👌',
  wave: '👋',
  warning: '⚠️',
  x: '❌',
  white_check_mark: '✅',
  heavy_check_mark: '✔️',
  question: '❓',
  exclamation: '❗',
  bulb: '💡',
  bug: '🐛',
  memo: '📝',
  book: '📖',
  link: '🔗',
  lock: '🔒',
  key: '🔑',
  zap: '⚡',
  boom: '💥',
  100: '💯',
  coffee: '☕',
  beer: '🍺',
  pizza: '🍕',
  cake: '🍰',
  sun: '☀️',
  moon: '🌙',
  cloud: '☁️',
  snowflake: '❄️',
  gear: '⚙️',
  hammer: '🔨',
  wrench: '🔧',
  package: '📦',
  mag: '🔍',
  bell: '🔔',
  trophy: '🏆',
  see_no_evil: '🙈',
  rainbow: '🌈',
  seedling: '🌱',
};
