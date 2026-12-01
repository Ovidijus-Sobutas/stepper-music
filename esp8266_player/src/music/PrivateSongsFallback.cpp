// No private built-in songs: used when the git-ignored PrivateSongs.cpp (made by
// tools/build_demos.ps1 from songs/private/built-in) does not exist, e.g. in a fresh clone.
// These are weak definitions: the ones in PrivateSongs.cpp replace them at link time.
#include "EmbeddedSongs.h"

__attribute__((weak)) extern const EmbeddedSong PRIVATE_SONGS[] = {{"", nullptr, 0}};
__attribute__((weak)) extern const size_t PRIVATE_SONG_COUNT = 0;
__attribute__((weak)) extern const EmbeddedPlaylist PRIVATE_PLAYLISTS[] = {{"", ""}};
__attribute__((weak)) extern const size_t PRIVATE_PLAYLIST_COUNT = 0;
