import { Platform } from 'react-native';

export const tokens = {
  colors: {
    // Brand palette
    primary: '#008080',
    primaryLight: '#E6F5F5',
    primaryMid: '#005959',
    primaryDark: '#002626',
    primaryBorder: '#B3DFDF',

    // Contrast & dark-hero surface tokens (auto-adapt when brand changes)
    onPrimary: '#FFFFFF',
    onDark: '#FFFFFF',
    onDarkMuted: '#B3DFDF',
    onDarkSubtle: '#80C7C7',
    onDarkMeta: '#8FB8B8',
    onDarkAccent: '#5EEAD4',
    onDarkSurface: 'rgba(255, 255, 255, 0.08)',
    onDarkSurfaceStrong: 'rgba(255, 255, 255, 0.12)',
    onDarkBorder: 'rgba(179, 223, 223, 0.24)',
    onDarkBorderStrong: 'rgba(179, 223, 223, 0.45)',
    onDarkBadgeSuccessBg: 'rgba(5, 150, 105, 0.22)',
    onDarkBadgeSuccessBorder: 'rgba(167, 243, 208, 0.40)',

    // Canvas & neutral surfaces
    background: '#F4F7F7',
    surface: '#EDF2F2',
    surfaceSubtle: '#F8FAFA',
    card: '#FFFFFF',
    overlay: 'rgba(0, 38, 38, 0.48)',

    // Typography & borders
    text: '#0F1F1F',
    textMuted: '#526A6A',
    border: '#D8E4E4',
    borderLight: '#EBF1F1',

    // Semantic status tokens
    error: '#DC2626',
    errorLight: '#FEE2E2',
    errorBorder: '#FECACA',
    errorSurfaceSubtle: 'rgba(220, 38, 38, 0.12)',
    errorDark: '#991B1B',
    success: '#059669',
    successLight: '#D1FAE5',
    successBorder: '#A7F3D0',
    successDark: '#065F46',
    warning: '#D97706',
    warningLight: '#FEF3C7',
    warningSurface: '#FFFBEB',
    warningBorder: '#FDE68A',
    warningDark: '#92400E',
    info: '#0284C7',
    infoLight: '#E0F2FE',
    infoBorder: '#C7D2FE',
    infoDark: '#075985',
  },
  spacing: {
    none: 0,
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 48,
  },
  typography: {
    fonts: {
      sans: Platform.select({
        ios: 'System',
        android: 'sans-serif',
        default: 'System',
      }),
      heading: Platform.select({
        ios: 'System',
        android: 'sans-serif-medium',
        default: 'System',
      }),
      mono: Platform.select({
        ios: 'Menlo',
        android: 'monospace',
        default: 'monospace',
      }),
    },
    fontSizes: {
      xs: 11,
      sm: 13,
      base: 15,
      lg: 17,
      xl: 20,
      xxl: 24,
      title: 28,
      hero: 38,
    },
    fontWeights: {
      regular: '400' as const,
      medium: '500' as const,
      semibold: '600' as const,
      bold: '700' as const,
      heavy: '800' as const,
    },
    lineHeights: {
      tight: 1.2,
      normal: 1.5,
      relaxed: 1.75,
    },
  },
  radii: {
    none: 0,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 22,
    full: 9999,
  },
  shadows: {
    none: {},
    sm: {
      shadowColor: '#002626',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 1,
    },
    md: {
      shadowColor: '#002626',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 8,
      elevation: 3,
    },
    lg: {
      shadowColor: '#002626',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
      elevation: 5,
    },
  },
} as const;

export type ThemeTokens = typeof tokens;
