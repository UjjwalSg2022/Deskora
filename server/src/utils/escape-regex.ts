/** Text from a person is matched as it was typed, and cannot be a slow pattern. */
export const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
