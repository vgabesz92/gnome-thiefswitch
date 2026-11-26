# ThiefSwitch

GNOME Shell-kiegészítő, amely az Alt+Tab váltót a kijelölt alkalmazás ikonjának színére festi: a felugró ablak háttere, kerete és ragyogása, valamint a kijelölt kártya ezt a színt kapja. A színt a [Color Thief](https://github.com/lokesh/color-thief) MMCQ-algoritmusa (Modified Median Cut Quantization) adja, amelyet a `colorThief.js` GJS-re átírva tartalmaz.

GNOME Shell 51-en tesztelve. Az alkalmazásváltót (`switch-applications`) és az ablakváltót (`switch-windows`) is lecseréli.

## Működés

- Az ikon pixeleiből a kiegészítő 5 bites csatornánként (32 768 rekeszes) hisztogramot készít, és MMCQ-val öt színre bontja. Ha a leggyakoribb szín fekete, fehér vagy szürke (az ikon alaplapja), egy telítettebb szín kerül helyette előre.
- A színt alkalmazásonként gyorsítótárazza. Az ikontéma váltásakor a gyorsítótár ürül.
- A feliratok színét a kártya becsült hátteréhez választja: fehér vagy sötét, attól függően, melyiknek nagyobb a WCAG-kontrasztja. Világos ikonszínnél így sötét lesz a felirat.
- Ha a kártyák nem férnek ki a képernyőn, a lista görgethetővé válik, és a széleinél levágja a kártyákat.

## Beállítások

- Színezés: mely elemek kapják a színt (váltóablak és kijelölt kártya, csak a kártya vagy csak a váltóablak), és az inaktív kártyák halvány színezése.
- Váltóablak: ragyogás és mérete, háttér színerőssége, keretvastagság, sarokkerekítés, belső margó.
- Kártyák: a kijelölt kártya ragyogása és átlátszatlansága, kártyaméret, ikonméret, térköz. Kis kártyánál a felirat és az ikon kisebb lesz.
- Működés: megnyitáskor az előző elem legyen-e kijelölve (ez a GNOME alapviselkedése; kikapcsolva az aktuális marad kijelölve), és az alkalmazásváltó csak az aktív munkaterület alkalmazásait mutassa-e. Az ablakváltó a GNOME saját `org.gnome.shell.window-switcher current-workspace-only` beállítását követi.
- Névjegy: verzió, a forráskód, a hibajelentés és a licenc linkje, valamint a Color Thief és a quantize szerzői.

A beállítások felülete magyarul a `po/hu.po` fordításból jelenik meg.

## Fájlok

- `extension.js` – belépési pont; az `InjectionManager`-rel cseréli le a gyári váltólistát.
- `switcher.js` – `ThiefAppSwitcher` és `ThiefWindowSwitcher`, közös alaposztállyal.
- `cardStyle.js` – méretek, színek és CSS-deklarációk, amelyeket a Shell és az előnézet is használ.
- `colorThief.js` – az MMCQ-algoritmus.
- `colorUtils.js` – színtér-átváltás, WCAG-kontraszt, paletta.
- `iconExtractor.js` – ikonkeresés (ikontéma, majd az ikonkönyvtárak) és színkinyerés.
- `prefs.js` – beállítások (libadwaita).
- `preview.js` – önálló GTK-ablak a stílus kipróbálásához.
- `schemas/` – GSettings-séma.
- `po/` – fordítási sablon és magyar fordítás.
- `packaging/arch/` – `PKGBUILD` és `build.sh` a pacman-csomaghoz; a kész csomag a `dist/` mappába kerül.
- `stylesheet.css` – a kártyák alapstílusa.

## Telepítés

### Arch Linux csomag (pacman)

```bash
packaging/arch/build.sh
sudo pacman -U dist/gnome-shell-extension-thiefswitch-1.2-1-any.pkg.tar.zst
gnome-extensions enable thiefswitch@gabeszm
```

A `build.sh` a forrásfájlokból tarballt készít, frissíti a `PKGBUILD` ellenőrzőösszegét, és a `makepkg`-gal a `dist/` mappába építi a csomagot. A tarball mindig ugyanolyan sorrendű, tulajdonosú és időbélyegű, ezért az ellenőrzőösszeg csak akkor változik, ha a tartalom is. A szkript a további argumentumokat a `makepkg`-nak adja át, például a `packaging/arch/build.sh --install` építés után telepít is.

A csomag rendszerszintű kiegészítőként telepít:
- a kiegészítő: `/usr/share/gnome-shell/extensions/thiefswitch@gabeszm/`;
- a séma: `/usr/share/glib-2.0/schemas/`, ezt a glib2 pacman hookja fordítja le;
- a fordítás: `/usr/share/locale/hu/LC_MESSAGES/thiefswitch.mo`;
- a licenc: `/usr/share/licenses/gnome-shell-extension-thiefswitch/LICENSE`.

Új verzió kiadásakor a `metadata.json` `version-name` mezőjét (pl. `1.2`) és a `PKGBUILD` `pkgver` értékét együtt kell emelni; ha eltérnek, a `build.sh` hibával leáll.

### Felhasználói telepítés zipből

```bash
gnome-extensions pack --force --podir=po \
  --schema=schemas/org.gnome.shell.extensions.thiefswitch.gschema.xml \
  --extra-source=cardStyle.js --extra-source=colorThief.js \
  --extra-source=colorUtils.js --extra-source=iconExtractor.js \
  --extra-source=switcher.js --extra-source=LICENSE
gnome-extensions install --force thiefswitch@gabeszm.shell-extension.zip
gnome-extensions enable thiefswitch@gabeszm
```

A séma lefordítását a `gnome-extensions install` elvégzi. Ha a csomag és a zip egyszerre van telepítve, a felhasználói (zipből telepített) példány az erősebb. Wayland alatt egy új kiegészítő az újbóli bejelentkezés után válik elérhetővé.

## Kipróbálás kijelentkezés nélkül

### Előnézet

```bash
glib-compile-schemas schemas
gjs -m preview.js
```

Az előnézet a telepített alkalmazások közül legfeljebb nyolcat mutat, a `schemas/` mappa beállításaival. Billentyűk: Tab és Shift+Tab vagy a nyilak a váltáshoz, 1–9 a közvetlen kijelöléshez, − és + a kártyaméret állításához, 0 az alapmérethez, Esc a kilépéshez.

### Beágyazott GNOME Shell

```bash
dbus-run-session gnome-shell --devkit --wayland
```

A beágyazott Shell külön munkamenet. A kiegészítőt abban is a `gnome-extensions enable` paranccsal kell bekapcsolni.

### Betöltés a futó Shellbe (Looking Glass)

Telepítés után, kijelentkezés nélkül: Alt+F2, majd `lg`, és a konzolba:

```javascript
const dir = Gio.File.new_for_path(`${GLib.get_user_data_dir()}/gnome-shell/extensions/thiefswitch@gabeszm`);
const ext = Main.extensionManager.createExtensionObject('thiefswitch@gabeszm', dir, 2);
await Main.extensionManager.loadExtension(ext);
await Main.extensionManager.enableExtension('thiefswitch@gabeszm');
```

A 2-es érték a felhasználói kiegészítő típusa (`ExtensionType.PER_USER`).

## Licenc

MIT, lásd [LICENSE](LICENSE). A `colorThief.js` a [Color Thief](https://github.com/lokesh/color-thief) (© 2015 Lokesh Dhakar) és a [quantize](https://github.com/lokesh/quantize) (© 2014 Olivier Lesnicki) MMCQ-algoritmusának GJS-portja; mindkettő MIT-licencű.
