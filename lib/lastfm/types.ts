export type LastFmImportMatch = {
  actId: string;
  actName: string;
  importedWeight: number;
  matchScore: number;
  matchedArtists: string[];
};

export type LastFmImportResult = {
  username: string;
  matchedActCount: number;
  matchedArtistCount: number;
  topArtistsConsidered: number;
  matches: LastFmImportMatch[];
  unmatchedTopArtists: string[];
};
