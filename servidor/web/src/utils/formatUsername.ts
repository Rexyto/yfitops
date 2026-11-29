export function capitalizeFirstCharacter(username: string): string {
  const [firstCharacter, ...remainingCharacters] = Array.from(username);
  return firstCharacter
    ? `${firstCharacter.toLocaleUpperCase('es')}${remainingCharacters.join('')}`
    : username;
}
