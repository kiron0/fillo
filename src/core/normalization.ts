const punctuationPattern = /[!*()[\]{}:;,.?'"`~_-]+$/g;

export const PROFILE_KEY_ALIASES: Record<string, string[]> = {
  fullName: ["full name", "name", "your name", "applicant name"],
  email: ["email", "email address", "mail"],
  phone: ["phone", "phone number", "mobile", "mobile number", "contact number"],
  studentId: ["student id", "student number", "id number", "roll"],
  address: ["address", "mailing address", "current address"],
  company: ["company", "organization", "organisation"],
  department: ["department", "faculty", "team"],
  designation: ["designation", "title", "job title", "role"],
};

const PROFILE_KEY_ALIASES_BY_SIGNATURE: Record<string, string[]> = Object.fromEntries(
  Object.entries(PROFILE_KEY_ALIASES).map(([key, aliases]) => [
    normalizeText(toProfileLabel(key)),
    aliases,
  ]),
);

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\u00a0/g, " ")
    .replace(/\*/g, "")
    .replace(punctuationPattern, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function toProfileLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^./, (char) => char.toUpperCase());
}

export function normalizeProfileCandidate(value: string): string {
  return normalizeText(toProfileLabel(value));
}

export function tokenize(value: string): string[] {
  const normalized = normalizeText(value);
  return normalized ? normalized.split(" ") : [];
}

export function optionEquals(left: string, right: string): boolean {
  return normalizeText(left) === normalizeText(right);
}

export function profileKeyCandidates(key: string): string[] {
  const label = normalizeProfileCandidate(key);
  const aliases = Object.hasOwn(PROFILE_KEY_ALIASES_BY_SIGNATURE, label) ? PROFILE_KEY_ALIASES_BY_SIGNATURE[label] : [];
  return Array.from(new Set([key, label, ...aliases].map(normalizeProfileCandidate).filter(Boolean)));
}
