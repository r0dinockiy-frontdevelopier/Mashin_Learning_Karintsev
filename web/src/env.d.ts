declare global {
  interface Window {
    electronAPI: {
      getPetMatchingStatus: () => Promise<any>
      preparePetMatching: () => Promise<any>
      getPetMatchingDemo: () => Promise<any>
      getPetMatchingSession: () => Promise<any>
      savePetMatchingSession: (state: unknown) => Promise<any>
      matchPetCatalogs: (left: unknown, right: unknown) => Promise<any>
      importPetCatalog: (data: ArrayBuffer, filename: string) => Promise<any>
      exportPetMatches: (rows: unknown) => Promise<string>
    }
  }
}

export {}
