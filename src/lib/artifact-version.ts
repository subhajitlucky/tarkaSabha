const MAX_VERSION_ATTEMPTS = 3

function isPrismaUniqueConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}

/**
 * Allocate against the latest saved version. The database's composite unique
 * index is the authority if two requests both read the same maximum.
 * Only retry a unique conflict from the single insert, never an ambiguous
 * timeout or a failure from reading the maximum.
 */
export async function createVersionedArtifact<T>(
  readLatest: () => Promise<number | null>,
  insert: (version: number) => Promise<T>
): Promise<T | null> {
  for (let attempt = 0; attempt < MAX_VERSION_ATTEMPTS; attempt++) {
    const latest = await readLatest()
    try {
      return await insert((latest ?? 0) + 1)
    } catch (error) {
      if (!isPrismaUniqueConflict(error)) throw error
    }
  }
  return null
}
