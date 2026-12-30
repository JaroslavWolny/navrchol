# NaVrchol

Počasí na túru po celé trase, **v hodinu, kdy tam podle svého tempa budeš**: mraky podle
výšky vůči vrcholu, vítr, srážky, teplota a dohlednost. Appka nic nehodnotí a neříká,
jestli jít. Ukáže všechno, co o počasí ví, a rozhodnutí nechá na člověku.
Mobilní PWA, česky, bez účtu a bez backendu.

**Živě: [navrchol.vercel.app](https://navrchol.vercel.app)** — na mobilu přidej na plochu.

## Proč to existuje

Běžné počasí appky odpovídají na otázku „jaké bude v sobotu". Na horách potřebuješ
odpověď na jinou: „v kolik mám vyrazit a co mě na hřebeni čeká, až tam v 9:20 dorazím".

## Jak se počítá přesnost

**Tvar počasí z nejjemnějšího modelu, rizika z ansámblu.** Tohle jsou dvě různé
otázky a dřív na obě odpovídala jedna věc. Teplota, oblačnost po vrstvách,
dohlednost a nulová izoterma se berou z nejjemnějšího modelu, který na dané místo
dosáhne (`best_match` — v Krkonoších ICON-D2 na 2,2 km, v Alpách ICON-CH1).
Horší varianta („může být až“) jde z pravého ansámblu:

| oblast | ansámbly | členů |
|---|---|---|
| Česko, Německo, Rakousko, Polsko, Alpy | ICON-D2-EPS + ICON-EU-EPS + ECMWF-ENS | 111 |
| zbytek Evropy | ICON-EU-EPS + ECMWF-ENS + GEFS | 122 |
| zbytek světa | ECMWF-ENS + GEFS + GEM | 103 |

Jemný ansámbl sahá jen na dva dny, proto se mísí s hrubšími a každý člen váží stejně.

**Proč ne „shoda čtyř modelů" jako číslo.** Porovnávat ICON-D2 (2,2 km) s ECMWF (11 km) měří
rozlišení, ne nejistotu: ICON-D2 dává na Sněžce nárazy 40—106 km/h, ECMWF 6—63.
Horší je, co ta míra dělala s předstihem — jemné modely po dvou dnech přestanou
vracet data, zbydou dva globály blízko sebe a „shoda" **roste**. Naměřeno na
Sněžce starým vzorcem: 61 % na zítřek, 49 % na pozítří, 77 % na příští pátek.
Ansámbl to má správně, protože jeho rozptyl s předstihem roste (test to hlídá).

**Čekané a horší.** Každá důležitá veličina má dvě čísla. Horší je u srážek a pocitové
teploty horší z dvojice „jemný model" a „p75 ansámblu", u nárazů p90 — ostrý jemný model
se nesmí ztratit v ansámblu hrubších členů a chvost ansámblu se nesmí ztratit za jedním
hezkým scénářem. Pravděpodobnost srážek není hodnota z modelu, ale podíl členů, kterým prší.

**Předpověď podél celé trati, ne jen v naklikaných bodech.** Trasa „parkoviště →
vrchol" měla dřív předpověď jen na parkovišti a na vrcholu; hřeben mezi nimi neměl
vlastní počasí vůbec. Teď se trať vzorkuje (`src/lib/sites.ts`): nejvyšší a nejnižší
místo, výrazné vrcholy po cestě (vyčnívají o 60 m nad okolí ±1,5 km) a pak
rovnoměrně po délce, nejvýš osm míst. Dvě místa blízko u sebe a ve stejné výšce se
sloučí. Každé jde do API se svou nadmořskou výškou, a pro každou hodinu túry se
teplota ještě přepočítá na výšku bodu trati, kde podle tempa jsi (6,5 °C/km).

**Ansámbl jen ve dvou výškách.** Ansámbl je velká odpověď a Open-Meteo ho počítá do
minutového limitu, takže se stahuje jen v nejnižším a nejvyšším místě a mezi nimi
se kvantily dopočítají lineárně podle výšky. Tlakové hladiny (vítr, teplotní
profil) se stahují zvlášť a jen pro místa nad hranicí lesa a pro vrchol.

**Vítr na hřebenech se dopočítává z volné atmosféry.** Model počítá vítr v 10 m
nad vyhlazeným terénem, takže na vrcholu fouká víc, než ukazuje. Nad hranicí lesa
(1 200 m) se proto dorovná na vítr v tlakové hladině ve výšce místa, a to podle toho,
o kolik místo vyčnívá nad okolí do 1 km — Sněžka celý, plošina u Labské boudy vůbec.
Stejný vítr jde i do pocitové teploty. Na sedmi stanicích ČHMÚ (červenec–prosinec
2026) je chyba průměrného větru 6,6 km/h místo 9,9 a appka zachytí 73 % hodin
s nárazy nad 75 km/h místo 61 %.

**Dva modely, ne jeden.** První tři dny se k nejjemnějšímu modelu přidá ALADIN od
ČHMÚ. Ukazuje se průměr, do rizika jde ten horší.

**Vrchol v mraku.** Přízemní dohlednost z modelu mlhu na vrcholu často nevidí, proto se
nad hranicí lesa bere i oblačnost ve výšce místa.

Měření, zdroje i to, co se zkusilo a nepomohlo, jsou v [docs/PREDPOVED.md](docs/PREDPOVED.md).

**Stoupání s hysterezí.** Prostý součet kladných rozdílů výšky započítá každý schod
šumu; u GPX z hodinek to jsou stovky metrů navíc. Počítá se s hysterezí 5 m, což
sedí na BRouter („filtered ascend" 871 m vs. 868 m u Sněžky). Výšky z GPX se před
výpočtem tempa vyhladí klouzavým průměrem přes ±40 m.

**Skutečná trasa, ne vzdušná čára.** Mezi body se dopočítá cesta po pěšinách
(BRouter, profil `hiking-beta`). U Sněžky z Pece je rozdíl 5,2 km vzdušnou čarou
vs. 7,0 km po pěšině. BRouter navíc vrací výšku v každém bodě, takže výškový profil
je zadarmo a Toblerova funkce se počítá na každém úseku zvlášť. Když BRouter nepojede, spadne se na vzdušnou čáru — ale s výškami terénu každých 150 m, ne jen s výškami koncových bodů.

**Počítá se hodinu po hodině, ne v bodech trasy.** Trasa o dvou bodech na šest
hodin by jinak ukázala dvě hodiny ze šesti a bouřka mezi nimi by nebyla vidět vůbec. Teď se pro každou hodinu túry dohledá, kde v tu hodinu podle
tempa jsi — včetně skutečné výšky trati, takže hřeben mezi dvěma waypointy se
bere jako hřeben.

**Túra tam a zpět je celá túra.** Plán uměl jen cestu tam: kdo si návrat nenaklikal
jako další body, tomu se počítala půlka — délka, rezerva do tmy i to, které
hodiny se vůbec ukázaly. Přitom odpoledne na sestupu přicházejí bouřky. Přepínač
v editoru trať zrcadlí (obrátka se neopakuje) a Tobler počítá klesání vlastní
rychlostí, takže návrat čas nezdvojnásobí, jen prodlouží.

**Pauza nahoře patří do plánu.** Dvacet minut na vrcholu posune návrat, rezervu do
tmy i nejpozdější start před bouřkou — a počítá se i počasí na ní, protože nahoře
sedíš v největším větru. U tam a zpět je pauza na obrátce, jinak na nejvyšším bodě.

**Tempo se dá zkalibrovat na sebe.** Rozdíl mezi lidmi je větší než rozdíl mezi
vzorci pro čas chůze (±30 %). V nastavení se zadá, za jak dlouho člověk opravdu
ušel některou z uložených tras, a všechny odhady se přepočítají jeho tempem.

**Na co narazíš: fakta místo bodů.** Appka dřív počítala skóre a verdikt jdi / zvaž /
nejdi. Jenže co komu vadí, je na něm, a jedno číslo zakryje, jestli za ním stojí mlha,
nebo vichr. Teď vypíše, co na túře překročí pevnou hranici, kdy, kde a jak moc
(`src/lib/conditions.ts`):

| jev | korálově | šedě |
|---|---|---|
| nárazy | od 75 km/h | od 50 km/h |
| bouřky | CAPE od 1 200 J/kg a srážky | CAPE od 500 J/kg |
| mlha | dohlednost pod 300 m | v mraku nebo pod 1 km |
| mokro, zima a vítr | pocitově do 6 °C, nárazy od 40 km/h, promočený | |
| mráz | pocitově do −15 °C, nárazy od 50 km/h | |
| déšť, sněžení, sníh | | od 1 mm/h, 0,5 cm/h, 20 cm na zemi |
| déšť nad hranicí mrazu | | od 0,2 mm/h |

Hlídá se horší varianta předpovědi: co se vypíše, nemusí přijít, ale může.

**Promočení se nevrací.** Osm stupňů, dva milimetry a nárazy 45 km/h vypadají každý
zvlášť nevinně, dohromady je to častý důvod zásahu horské služby. Kdo jednou zmokl
(1,5 mm), počítá se jako mokrý až do konce túry, i když přestane pršet.

**Sníh není déšť.** Vodní hodnota sněžení se od srážek odečte. Ležící sníh zpomaluje
tempo: prošlapávání se počítá po úsecích podle výšky sněhu v jejich nadmořské výšce,
takže v půl metru vyjde návrat o hodiny později.

**Obrat před bouřkou v hodinách, ne ve frázi.** Appka najde první hodinu, kdy CAPE
přeleze 500 J/kg a aspoň dvě pětiny členů hlásí srážky, a od ní odečte sestup
z nejvyššího bodu pod hranici lesa (po skutečné trati, kratším z obou směrů). Z toho
vyjde čas obratu a nejpozdější start.

**Rozpočet světla a stav terénu.** Na Počasí je rezerva mezi koncem túry
a západem slunce a kolik spadlo za 24 a 48 hodin před startem — rozbahněná pěšina,
klouzavé kameny a vysoká voda v brodech jsou věci, které předpověď na samotný den
neřekne.

**Kdy jít bez doporučení.** Tabulka dnů při stejném čase startu a mapa startů den × hodina
s přepínačem veličiny (nárazy, pocitově, srážky, mraky). Políčko je celá túra při tom
startu a je v něm přímo hodnota. Návrat po tmě se neschová, jen označí čárkou.

**Radar u trasy.** RainViewer, poslední dvě hodiny, bez klíče.

**Barevnost východu a západu** se počítá z oblačnosti po vrstvách: vysoká chytá
barvu (ideál kolem 45 %), nízká zacloní obzor a je proto **násobič**, ne sčítanec —
při zavřeném obzoru nepomůže sebehezčí cirrus nad hlavou.

**Meteogram je hlavní.** Vrstvy nízká/střední/vysoká neřeknou, jestli mrak leží pod
vrcholem, na něm, nebo nad ním. Pro vrchol se proto zvlášť stahuje oblačnost v deseti
tlakových hladinách (1000–300 hPa) i s jejich skutečnou výškou a kreslí se podle
nadmořské výšky. Má tři pohledy:

- **Túra** — mraky v čase a v nich hora, po které jdeš. Kde čára cesty vejde do šedé,
  vejdeš do mraku. Pod tím vítr, nárazy a srážky v místě, kde v tu hodinu budeš.
- **Celý týden** — totéž pro vrchol na celý výhled, s teplotou.
- **Modely** — až dvanáct modelů vedle sebe (`src/lib/models.ts`): teplota každého
  a jejich průměr, srážky podle toho, kolik modelů je čeká, a oblačnost po šesti hodinách.
  Stahuje se až po otevření záložky. Ukazuje, kde se předpovědi rozcházejí; čísla jinde
  v appce na něm nestojí, viz „Proč ne shoda čtyř modelů". Nárazy chybí schválně, bez
  dorovnání na hřeben by vycházely slabší, než budou.

Pod grafem je tentýž obsah slovy (`src/lib/describe.ts`): kde leží mrak vůči vrcholu, kdy
a kolik spadne, odkud a jak fouká. Hladiny jsou od sebe stovky metrů, takže hrana mraku
je odhad mezi nimi. Hladiny pod terénem modelu (v horách 1000 hPa) jsou extrapolované,
takže mlha v nížinách je orientační.

**Na fotky se počítá i to, co se nedá stáhnout.** Open-Meteo dává jen východ
a západ pro rovný obzor, takže zbytek si appka spočítá sama (`src/lib/sun.ts`,
`horizon.ts`, `inversion.ts`):

- **Skutečný obzor.** Výšky terénu ve vějíři kolem azimutu slunce řeknou, kdy
  slunce doopravdy vyleze. Ze Sněžky o jedenáct minut dřív než podle tabulky
  (z vrcholu vidíš za obzor), z Pece pod Sněžkou o tři hodiny později a
  v prosinci tam nevyleze vůbec.
- **Modrá a zlatá hodina jako okna**, ne jako okamžik. A nejsou to hodiny:
  v prosinci trvá zlaté světlo skoro sedmdesát minut, v červnu padesát tři —
  slunce tehdy stoupá strměji. Z toho appka dopočítá, v kolik vyrazit, abys
  na vrcholu stál na začátku toho okna.
- **Moře mlhy.** Inverze se pozná z teplotního profilu po tlakových hladinách:
  běžně teplota s výškou klesá, v inverzi roste a horní hrana té vrstvy je
  hladina mlhy. K fotce je pak potřeba být nad ní — pod ní stojíš v mlze.
- **Měsíc a tma.** Fáze, východ a západ Měsíce a astronomický soumrak; k tomu
  výška jádra Mléčné dráhy, protože z padesáté rovnoběžky vyleze sotva na
  jedenáct stupňů a jen část roku.
- **Zákal.** Na vrstvené hřebeny nerozhoduje přízemní dohlednost, ale aerosol
  v celém sloupci (Air Quality API). Je to odhad, ne měření.

## Jak to vypadá a proč

Vzhled je podle návrhu v `design/redesign-2026-10` (`DESIGN.md` a mockupy obrazovek).
Tokeny a sdílené prvky jsou v `src/styles.css`.

**Alpský monochrom a jedna barva.** Kamenně šedá plocha (`#E9EBE6`), skoro černý
inkoust a jediná výrazná barva, limetková. Barva se objeví jen tam, kde nese význam:
limetková je aktivní stav a tvoje cesta, korálová a červená hodnota za nebezpečnou
hranicí, modrá srážky a nula. Barva nikdy nestojí sama, vždy je u ní číslo nebo slovo.

**Jedno písmo, sedm velikostí.** Archivo s proměnnou šířkou: úzké tučné na titulky a velká
čísla, běžné na zbytek. Velikosti 12, 14, 16, 20, 28, 40 a 56 px jsou v `styles.css` jako
`--t-*`, jiné se nepoužívají. Číslice jsou stejně široké, popisky malými písmeny, aby
jednotky zůstaly správně (m, ne M). Písmo je v balíčku (`@fontsource-variable`), ne z Google Fonts: appka musí jet bez signálu a nemá
komu hlásit, kdo si ji otevřel.

**Vlastní je to, co ukazuje data.** Čtyři velká čísla pro nejvyšší místo v hodinu, kdy
tam budeš, meteogram s horou uvnitř mraků, tabulka hodin, mapa startů a trasa na mapě,
na které jsou úseky se silným větrem nebo hustou mlhou korálové.

**Plovoucí černá lišta.** Pět záložek, aktivní má limetkový podklad; obsah pod
lištou plynule mizí do pozadí. Editor trasy je podřízená obrazovka bez lišty:
Zrušit / Uložit nahoře, mapa přes celou šířku a pod ní panel, který ji o kus překrývá.

**Logo je turistická značka.** Pruhy bílá–limetková–bílá na černém čtverci.
Ikona na ploše zatím zůstává původní (trojúhelník KČT „k vrcholu").

**Zatím jen světlý režim.** Tmavý je vypnutý, dokud nebude navržený.

Texty jsou krátké a česky sázené: pevné mezery za jednopísmennými předložkami
(`vlna()` ve `format.ts`), čas bez úvodní nuly, typografické minus.

Táhnutím dolů se stáhne nová předpověď; poslední předpověď každé trasy zůstává
v IndexedDB, takže bez signálu appka ukáže plán a řekne, jak je starý.

## Stack

Vite + React + TypeScript, Leaflet nad OpenTopoMap, Vitest, písmo Archivo z `@fontsource-variable`. Trasy jde naklikat, najít podle jména, nebo nahrát jako GPX (Mapy.cz, Komoot, hodinky). **Žádný backend** —
Open-Meteo i BRouter mají CORS a nechtějí klíč, takže se volají rovnou z prohlížeče.

## Vývoj

```bash
nvm use 20
npm install
npm run dev
npm test        # jednotkové i živé testy proti Open-Meteo, BRouteru a výškám
                # živé se přeskočí, když API hlásí minutový limit (429)
npm run build
```

## Data

- [Open-Meteo](https://open-meteo.com) — předpověď, geokódování, výšky (CC-BY 4.0)
- [ČHMÚ ALADIN](https://open-meteo.com/en/docs/chmi-api) přes Open-Meteo — druhý model na první tři dny
- [Open-Meteo Ensemble](https://open-meteo.com/en/docs/ensemble-api) — ansámbl pro rizika
  (bez klíče, ale s minutovým limitem; když nedorazí, appka jede dál z jemného modelu
  a řekne to)
- [BRouter](https://brouter.de) — routování po pěšinách
- [Waymarked Trails](https://hiking.waymarkedtrails.org) — značené turistické trasy nad mapou v editoru
- [ČHMÚ](https://opendata.chmi.cz) a [IMGW](https://danepubliczne.imgw.pl) — měření z horských stanic, jen na ověření (appka je nestahuje)
- [RainViewer](https://rainviewer.com) — srážkový radar
- [OpenTopoMap](https://opentopomap.org) / OpenStreetMap — mapové dlaždice (CC-BY-SA)
- Esri Light/Dark Gray Canvas — neutrální podklad pod radar

## Testování iOS geometrie bez telefonu

iOS dává PWA přidané na plochu různé okno podle toho, jaký status bar si appka
vyžádala **v okamžiku instalace** — pozdější aktualizace s tím nehnou.
`tools/ios-harness.html` obě varianty vykreslí vedle sebe:

```bash
npm run dev -- --port 5185
cp tools/ios-harness.html public/__ios.html
open http://127.0.0.1:5185/__ios.html
rm public/__ios.html   # ať se to nevystavuje v produkci
```

Naměřeno na iPhonu 15 Pro (obrazovka 393×852):

| | rozpěrka | nadpis | lišta končí | pás dole |
|---|---|---|---|---|
| `black-translucent` | 59px | y=79 ✓ | 793 | **59 px** — mimo webové okno |
| `black` | 0px | y=79 ✓ | 852 | 0 px |

U `black-translucent` iOS okno o horní zónu zkrátí (393×793), ale zónu dál hlásí
jako 59px. Spodních 59 px obrazovky pak appce vůbec nepatří a **zevnitř se to
opravit nedá** — jediná cesta je smazat ikonu z plochy a přidat ji znovu.

## Když se nasazená změna neprojeví

Skoro vždycky je to zaseklý service worker. Otevři appku s `?clear-sw=1` — odregistruje
se a vyčistí všechny cache.
