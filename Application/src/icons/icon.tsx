import React from 'react';
import { Text, StyleSheet, type TextStyle, type ColorValue } from 'react-native';
import { useTheme } from '@/theme';
import { MATERIAL_SYMBOL_GLYPHS, type IconName } from './glyph-map';

export interface IconProps {
  name: IconName;
  size?: number;
  color?: ColorValue;
  style?: TextStyle;
}

export function Icon({ name, size = 20, color, style }: IconProps) {
  const { tokens } = useTheme();
  const iconColor = color ?? tokens.colors.text;
  const glyph = MATERIAL_SYMBOL_GLYPHS[name] ?? MATERIAL_SYMBOL_GLYPHS.info;

  return (
    <Text
      allowFontScaling={false}
      accessible={false}
      style={[
        styles.icon,
        {
          fontSize: size,
          lineHeight: size + 2,
          width: size + 2,
          height: size + 2,
          color: iconColor,
        },
        style,
      ]}
    >
      {glyph}
    </Text>
  );
}

const styles = StyleSheet.create({
  icon: {
    fontFamily: 'MaterialSymbols_400Regular',
    fontWeight: 'normal',
    fontStyle: 'normal',
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});
