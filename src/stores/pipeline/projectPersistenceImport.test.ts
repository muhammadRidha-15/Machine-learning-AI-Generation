import { describe, expect, it } from 'vitest'
import { parseProjectValidationFailure } from './projectPersistenceImport'

describe('parseProjectValidationFailure', () => {
  it('returns the safe registry rejection contract from a command error', () => {
    expect(
      parseProjectValidationFailure(
        JSON.stringify({
          code: 'unsupported-schema',
          reason: 'Versi proyek lebih baru dan belum didukung aplikasi ini.',
        }),
      ),
    ).toEqual({
      code: 'unsupported-schema',
      reason: 'Versi proyek lebih baru dan belum didukung aplikasi ini.',
    })
  })

  it('does not treat arbitrary command text as a registry rejection', () => {
    expect(parseProjectValidationFailure('gagal membaca file')).toBeNull()
  })
})
