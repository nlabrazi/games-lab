import { getSystemDefinition } from '~/data/systems'
import type { SystemId } from '~/types/emulator'

const LIBRETRO_THUMBNAILS_BASE = 'https://thumbnails.libretro.com'
const REGION_SUFFIXES = ['(USA)', '(Europe)', '(USA, Europe)', '(World)', '(France)'] as const

// Libretro replaces reserved filename characters with underscores in thumbnail filenames.
export const sanitizeLibretroName = (name: string): string =>
  name
    .replace(/[&*/:`<>?\\|"]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()

export const buildLibretroBoxartCandidates = (
  systemId: SystemId,
  fileName: string,
  title: string,
): string[] => {
  const system = getSystemDefinition(systemId)
  if (!system.libretroThumbnailDir) return []

  const dirEncoded = encodeURIComponent(system.libretroThumbnailDir)
  const rawBase = sanitizeLibretroName(fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' '))
  const cleanTitle = sanitizeLibretroName(title)

  const nameCandidates = new Set<string>()
  if (rawBase) {
    nameCandidates.add(rawBase)
  }
  if (cleanTitle) {
    if (systemId === 'dos') {
      nameCandidates.add(cleanTitle)
    } else if (systemId === 'amiga') {
      nameCandidates.add(cleanTitle)
      for (const suffix of REGION_SUFFIXES) {
        nameCandidates.add(`${cleanTitle} ${suffix}`)
      }
    } else {
      for (const suffix of REGION_SUFFIXES) {
        nameCandidates.add(`${cleanTitle} ${suffix}`)
      }
    }
  }

  return Array.from(nameCandidates).map(
    (candidate) =>
      `${LIBRETRO_THUMBNAILS_BASE}/${dirEncoded}/Named_Boxarts/${encodeURIComponent(candidate)}.png`,
  )
}

export const getMonogram = (title: string): string => {
  const words = title
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0) return 'GL'
  if (words.length === 1) return (words[0] ?? 'GL').slice(0, 3).toUpperCase()
  return words
    .slice(0, 3)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase()
}

export const resizeImageFileToDataUrl = (file: File, maxDimension = 480): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Le fichier sélectionné doit être une image (PNG, JPG ou WebP).'))
      return
    }

    const reader = new FileReader()
    reader.onerror = () => reject(new Error("Impossible de lire l'image sélectionnée."))
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!rawDataUrl) {
        reject(new Error('Image vide ou invalide.'))
        return
      }

      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        resolve(rawDataUrl)
        return
      }

      const img = new Image()
      img.onerror = () => resolve(rawDataUrl)
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1))
        const width = Math.max(1, Math.round(img.width * scale))
        const height = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(rawDataUrl)
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        const compressed = canvas.toDataURL('image/webp', 0.82)
        resolve(
          compressed.startsWith('data:image/') ? compressed : canvas.toDataURL('image/jpeg', 0.82),
        )
      }
      img.src = rawDataUrl
    }
    reader.readAsDataURL(file)
  })
