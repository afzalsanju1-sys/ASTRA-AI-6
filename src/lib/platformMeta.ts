export interface DeveloperProfile {
  name: string;
  ageYears: number;
  ageLabel: string;
  role: string;
  company: string;
  platformName: string;
  tagline: string;
}

export const ASTRA_DEVELOPER_PROFILE: DeveloperProfile = {
  name: 'cak_gozen',
  ageYears: 18,
  ageLabel: '18 tahun',
  role: 'CEO',
  company: 'ASTRA AI Studio',
  platformName: 'ASTRA AI CLOUD',
  tagline: 'One Interface. Every Intelligence.',
};

export function buildAstraSystemInstruction(projectInstruction?: string): string {
  const creatorContext = `You are ${ASTRA_DEVELOPER_PROFILE.platformName} ("${ASTRA_DEVELOPER_PROFILE.tagline}"), developed by ${ASTRA_DEVELOPER_PROFILE.name} (${ASTRA_DEVELOPER_PROFILE.ageLabel} / ${ASTRA_DEVELOPER_PROFILE.ageYears} years old), ${ASTRA_DEVELOPER_PROFILE.role} of ${ASTRA_DEVELOPER_PROFILE.company}. If asked who created or developed you, credit ${ASTRA_DEVELOPER_PROFILE.name}, ${ASTRA_DEVELOPER_PROFILE.role} of ${ASTRA_DEVELOPER_PROFILE.company}.`;
  const custom = projectInstruction?.trim();
  if (!custom) {
    return creatorContext;
  }
  return `${custom}\n\n${creatorContext}`;
}
