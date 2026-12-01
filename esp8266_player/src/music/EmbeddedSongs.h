// Demo songs compiled into flash (PROGMEM), in the .stepper format described in SongLibrary.h.
// Only SongLibrary reads them, to install them into LittleFS.
#pragma once
#include <Arduino.h>

struct EmbeddedSong {
  const char *name;
  const uint8_t *data;  // PROGMEM: read with memcpy_P
  size_t size;
};

extern const EmbeddedSong EMBEDDED_SONGS[];  // public demos (EmbeddedSongs.cpp, in git)
extern const size_t EMBEDDED_SONG_COUNT;
// The owner's own songs (PrivateSongs.cpp, generated and git-ignored). Without that file the
// empty, weak definitions in PrivateSongsFallback.cpp are used: no private songs.
extern const EmbeddedSong PRIVATE_SONGS[];
extern const size_t PRIVATE_SONG_COUNT;

// Built-in playlists, installed with the songs: one song name per line.
struct EmbeddedPlaylist {
  const char *name;
  const char *songs;
};
extern const EmbeddedPlaylist EMBEDDED_PLAYLISTS[];  // EmbeddedSongs.cpp ("Classical": the demos)
extern const size_t EMBEDDED_PLAYLIST_COUNT;
extern const EmbeddedPlaylist PRIVATE_PLAYLISTS[];   // PrivateSongs.cpp (songs/private/playlists.txt)
extern const size_t PRIVATE_PLAYLIST_COUNT;
