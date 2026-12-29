Meranti is free to use, change and pass on without conditions (0BSD). What comes with it has
licences of its own, and the texts are in this folder:

  app.txt           libraries, fonts and code that Meranti itself is made of
  tectonic.txt      Tectonic, the LaTeX engine; as a whole under the GPL, version 3 or later
  texlab.txt        texlab, for completion; GPL, version 3
  biber.txt         biber, for bibliographies; Artistic License 2.0
  libxcrypt.txt     libcrypt, which biber needs; LGPL, version 2.1 or later
  dictionaries.txt  the dictionaries for checking spelling
  appimage-runtime.txt  only in the AppImage: the program that opens it
  system/           only in the AppImage: libraries of the Linux it was built on

The programs run on their own, beside Meranti, and are unchanged.

Source code: app.txt has an address for each library. sources.tsv has those for the programs and
dictionaries, with their SHA-256, and system/SOURCES.txt those for the system's libraries. For the
AppImage, it is also in the files called “sources” beside it at
https://github.com/irvinavalos/meranti/releases
