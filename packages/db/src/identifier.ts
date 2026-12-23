// PostgreSQL identifiers: quoting, truncation, and the check of their length.

/** Quotes `name` as a PostgreSQL identifier, which keeps its case and any characters in it. */
export function quoteIdentifier(name: string): string {
  // Few names contain a quote, and `replaceAll` is slow even when it finds none.
  return `"${name.includes('"') ? name.replaceAll('"', '""') : name}"`
}

/** Most bytes of an identifier that PostgreSQL keeps; it truncates a longer one ([PostgreSQL](https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-IDENTIFIERS)). */
export const maxIdentifierBytes = 63

/** Most bytes a character other than ASCII takes in a server encoding, such as UTF-8 and EUC_TW ([PostgreSQL](https://www.postgresql.org/docs/current/multibyte.html)). */
export const maxCharacterBytes = 4

/**
 * Returns the longest prefix of `name` that takes at most `maxBytes` bytes counted as one byte for an ASCII character and 4 for any other, the most that a server encoding takes, so that it fits `maxBytes` in any server encoding.
 *
 * A server encoding that takes fewer bytes for a character may fit a longer prefix.
 */
export function cutIdentifier(name: string, maxBytes: number): string {
  // A UTF-16 code unit is at most one character, so a short name fits without counting.
  if (name.length * maxCharacterBytes <= maxBytes) {
    return name
  }
  return cutName(name, maxBytes, countMostBytes)
}

/**
 * Returns `name` as PostgreSQL keeps it in a database of encoding UTF-8: the longest prefix of whole characters that takes at most `maxIdentifierBytes` bytes in UTF-8.
 *
 * Another encoding may take a different number of bytes for a character other than ASCII, so PostgreSQL may keep another prefix there; `cutIdentifier` gives a prefix that every encoding keeps.
 */
export function truncateIdentifier(name: string): string {
  // A UTF-16 code unit takes at most 3 bytes in UTF-8, since a surrogate pair takes 4, so a short name fits without counting.
  if (name.length * 3 <= maxIdentifierBytes) {
    return name
  }
  return cutName(name, maxIdentifierBytes, countUtf8Bytes)
}

/**
 * Throws if `name` is longer than 63 bytes in UTF-8, since PostgreSQL would truncate it, and two names truncated to one would name one object.
 *
 * `subject` is what has the name, such as `a table`, for the message of the error.
 */
export function checkIdentifierLength(subject: string, name: string): void {
  const kept = truncateIdentifier(name)
  if (kept !== name) {
    throw new Error(
      `Cannot use "${name}" as the name of ${subject}: it is longer than ${maxIdentifierBytes} bytes in UTF-8, so PostgreSQL would truncate it to "${kept}"; use a shorter name`,
    )
  }
}

/** Returns the longest prefix of `name` of whole characters that takes at most `maxBytes` bytes, counted for each code point by `countBytes`. */
function cutName(name: string, maxBytes: number, countBytes: (code: number) => number): string {
  let bytes = 0
  for (let index = 0; index < name.length;) {
    const code = name.codePointAt(index)!
    bytes += countBytes(code)
    if (bytes > maxBytes) {
      return name.slice(0, index)
    }
    // A surrogate pair is one character, so the prefix never splits it.
    index += code < 0x10000 ? 1 : 2
  }
  return name
}

/** Returns the most bytes that the character of `code` takes in a server encoding. */
function countMostBytes(code: number): number {
  return code < 0x80 ? 1 : maxCharacterBytes
}

/** Returns the bytes that the character of `code` takes in UTF-8; a lone surrogate takes the 3 bytes of U+FFFD, which a driver sends in its place. */
function countUtf8Bytes(code: number): number {
  if (code < 0x80) return 1
  if (code < 0x800) return 2
  return code < 0x10000 ? 3 : 4
}
