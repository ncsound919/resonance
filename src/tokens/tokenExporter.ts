import tokens from './designTokens.json';

export function generateCppDesignTokensHeader(): string {
  const lines: string[] = [
    '// Auto-generated from src/tokens/designTokens.json — single source of truth',
    '#pragma once',
    '#include <cstdint>',
    '',
    'namespace ResonanceTokens {',
    '',
    'struct ChassisColors {',
    `    static constexpr uint32_t bgPrimary      = 0xFF${tokens.chassis.bgPrimary.slice(1)};`,
    `    static constexpr uint32_t bgPanel        = 0xFF${tokens.chassis.bgPanel.slice(1)};`,
    `    static constexpr uint32_t bgElevated     = 0xFF${tokens.chassis.bgElevated.slice(1)};`,
    `    static constexpr uint32_t borderHairline = 0xFF${tokens.chassis.borderHairline.slice(1)};`,
    `    static constexpr uint32_t textPrimary    = 0xFF${tokens.chassis.textPrimary.slice(1)};`,
    `    static constexpr uint32_t textMuted      = 0xFF${tokens.chassis.textMuted.slice(1)};`,
    `    static constexpr uint32_t focusRing      = 0xFF${tokens.chassis.focusRing.slice(1)};`,
    `    static constexpr int      transitionMs   = ${tokens.chassis.transitionMs};`,
    '};',
    '',
    'namespace FaceAccents {',
  ];

  for (const [faceId, face] of Object.entries(tokens.faces)) {
    lines.push(`    static constexpr uint32_t ${faceId}Accent = 0xFF${face.accent.slice(1)};`);
    lines.push(`    static constexpr uint32_t ${faceId}Secondary = 0xFF${face.accentSecondary.slice(1)};`);
  }

  lines.push('}', '', 'namespace ParamIDs {');

  for (const [faceId, params] of Object.entries(tokens.parameters)) {
    lines.push(`    // ${faceId}`);
    for (const p of params) {
      const constName = p.id.replace(/\./g, '_');
      lines.push(`    inline constexpr const char* ${constName} = "${p.id}";`);
    }
  }

  lines.push(
    '}',
    '',
    '// Lock-free DSP -> UI Snapshot Bus (aligned for 60Hz JUCE WebBrowserComponent relay)',
    'struct alignas(64) DspSnapshotPacket {',
    '    uint32_t activeInstrument = 0;',
    '    float masterLevelL = 0.0f;',
    '    float masterLevelR = 0.0f;',
    '    float topModalAmplitudes[16] {};',
    '    float outputScope[128] {};',
    '    float bridgeForceMap[12] {};',
    '    float tineDisplacement = 0.0f;',
    '    float tonebarDisplacement = 0.0f;',
    '    float reedDisplacement = 0.0f;',
    '    float capacitancePf = 0.0f;',
    '    float speakingLengthRatio = 0.0f;',
    '    float bellModeAmplitudes[8] {};',
    '};',
    '',
    '} // namespace ResonanceTokens',
    ''
  );

  return lines.join('\n');
}
