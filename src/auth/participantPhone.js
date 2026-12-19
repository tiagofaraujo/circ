// Contact phone validation, shared by the profile and registration APIs.
// This does not verify ownership or replace the separate MB WAY phone checks.
export function isValidParticipantPhone(value) {
  if (typeof value !== 'string' || value.length > 40 || !/^[+0-9 ().-]+$/.test(value)) return false;
  const phone = value.replace(/[ ().-]/g, '').replace(/^00/, '+');
  if (phone.startsWith('+351')) return /^\+351[29]\d{8}$/.test(phone);
  if (phone.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test(phone);
  return /^[29]\d{8}$/.test(phone);
}

export function hasParticipantPhone(profile) {
  const personal = profile?.personalDetails || profile?.personal || {};
  const phone = profile?.mobile ?? profile?.phone ?? profile?.telephone ?? profile?.telemovel
    ?? personal.mobile ?? personal.phone;
  return isValidParticipantPhone(phone);
}

export const participantPhoneHelp = {
  pt: 'Indique um número de telefone válido. Para Portugal, use 9 algarismos. Para outros países, inclua o indicativo internacional (ex.: +44 7700 900123).',
  en: 'Enter a valid phone number. For Portugal, use 9 digits. For other countries, include the international country code (e.g. +44 7700 900123).',
};
