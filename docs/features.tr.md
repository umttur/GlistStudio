# Glist Studio neler yapar?

[English](features.md) | **Türkçe**

Glist Studio, [Glist Engine](https://github.com/GlistEngine/GlistEngine) ile oyun ve uygulama geliştirmek için ücretsiz ve hafif bir masaüstü geliştirme ortamıdır (IDE). Windows, macOS ve Linux'ta çalışır. **[Son sürümü indirin](https://github.com/umttur/GlistStudio/releases/latest)**

![Glist Studio'da açık küçük bir Glist projesi: Bağımlılıklar altında motoru gösteren gezgin, clangd'nin renklendirdiği Glist Engine stilinde C++ kodu ve Çıktı panelinde tamamlanmış bir derleme](images/editor.png)

- **Buradan başlayın**: [Başlarken](#getting-started)
- **Kod yazın**: [Projeler](#projects), [Kod düzenleyici](#code-editor), [Biçimlendirme](#formatting), [Arama](#search), [Shader'lar](#shaders)
- **Oyununuzun dosyalarıyla çalışın**: [Resimler ve sprite sayfaları](#images-and-sprite-sheets), [3B modeller, video ve ses](#3d-models-video-and-sound), [Veritabanları ve çeviriler](#databases-and-translations), [Arayüz tasarımcısı](#gui-designer)
- **Derleyin ve deneyin**: [Derleme ve çalıştırma](#build-and-run), [Derleme önbelleği](#build-cache), [Hata ayıklayıcı](#debugger), [Profil çıkarma](#profiling), [Tarayıcıda çalıştırma](#run-in-the-browser)
- **Başkalarına verin**: [Çevrimiçi Paylaş](#share-online), [Dışa aktarma](#export)
- **Araçlarla çalışın**: [Git](#git), [Terminal](#terminal), [Kodlama ajanları](#coding-agents), [Eklentiler](#plugins), [Glist Engine](#glist-engine)
- **Sorunsuz çalışsın**: [Diller, temalar ve ölçek](#languages-themes-and-scale), [Güncellemeler ve indirmeler](#updates-and-downloads), [IDE'yi Onar](#repair-ide), [Microsoft Defender](#microsoft-defender)

Bu sayfa en yeni sürümü anlatır. Sizdeki sürümde henüz olmayan bir özellik bir sonraki sürümle gelir. Beklemek istemezseniz Ayarlar > Genel bölümünde "Önizlemeleri de indir" seçeneğini açın. Kısayollar Windows ve Linux'taki hâlleriyle yazılmıştır; Mac'teki karşılıklarını menülerde görebilirsiniz.

<a id="getting-started"></a>

## Başlarken

1. [Son sürümden](https://github.com/umttur/GlistStudio/releases/latest) bilgisayarınıza uygun dosyayı indirin: Mac için `.dmg`, Windows için kurulum `.exe`'si, Linux için AppImage. Windows ilk seferde "Windows kişisel bilgisayarınızı korudu" uyarısını gösterebilir; "Ek bilgi"ye, ardından "Yine de çalıştır"a tıklayın. [Kurulum hakkında daha fazlası (İngilizce)](../README.md#installing)
2. Glist Studio'yu başlatın. Bilgisayarda Glist Engine henüz yoksa stüdyo onu kurmayı önerir.
3. Dosya > Yeni Proje'yi seçin, projeye bir ad verin, derleyip çalıştırmak için F5'e basın.

<a id="projects"></a>

## Projeler

- **Yeni projeler** üç şablondan biriyle başlar: GlistApp, GlistConsoleApp ya da GlistGUIApp.
- **Gezgin** ile dosya ve klasör oluşturabilir, yeniden adlandırabilir, kopyalayabilir, taşıyabilir ve silebilirsiniz; birkaçını birden seçmek de mümkündür. Taşımak için sürükleyin. Sistemin dosya yöneticisinden bıraktığınız dosyalar projeye kopyalanır.
- Gezgindeki **Bağımlılıklar** bölümünde motor ve projenin kullandığı eklentiler bulunur. Onların dosyalarıyla da aynı şekilde çalışabilirsiniz.
- **Yeni C++ Sınıfı**, başlık ve kaynak dosyalarıyla birlikte bir sınıf oluşturur.
- **CMake ile uğraşmanız gerekmez.** Kaynak dosyası oluşturduğunuzda, adını değiştirdiğinizde ya da sildiğinizde `CMakeLists.txt` güncellenir. Bir CMake dosyası değişince CMake kendiliğinden yeniden yapılandırılır; böylece kod yardımı yeni dosyaları ve eklentileri derleme yapmadan tanır.
- **Yanlış yerdeki bir proje**, CMake'te hata vermek yerine bunu açılırken söyler. Örneğin İndirilenler klasörüne açılmış bir proje, tek tıkla `myglistapps` içine kopyalanır ve oradan açılır. Derlemenin kabul etmeyeceği adlar ve OneDrive ya da iCloud'un eşitlediği klasörler için de uyarı verilir.

<a id="code-editor"></a>

## Kod düzenleyici

C ve C++ düzenleyicisi, VS Code'da da kullanılan Monaco'dur. Kod yardımı clangd'den gelir:

- yazarken altı çizilen hatalar ve hızlı düzeltmeler
- kod tamamlama, tanıma gitme, referansları bulma ve yeniden adlandırma
- yan yana iki düzenleyici: bir sekmeyi kenara sürükleyin ya da Sağa Böl'ü seçin

clangd projeyi ilk derlemeden sonra tanır. clangd yoksa düzenleyici kodu yalnızca renklendirir.

<a id="formatting"></a>

## Biçimlendirme

Düzen > Dosyayı Yeniden Biçimlendir, bütün dosyayı ya da seçili satırları biçimlendirir. Kaydettiğinizde ise yalnızca değiştirdiğiniz satırlar biçimlendirilir ve `#include` satırlarının sırasına dokunulmaz.

Stili Ayarlar > Düzenleyici bölümünden seçin: Glist Engine'in kendi stili (sekmeyle girinti, aynı satırda süslü parantez, boşluksuz `if(`), projenin `.clang-format` dosyası ya da hiçbiri.

<a id="search"></a>

## Arama

- **Her Yerde Ara**, iki kez Shift: dosyalar, sınıflar, fonksiyonlar ve komutlar
- **Dosyalarda Bul**, Ctrl+Shift+F: projenin dosyalarındaki metinler
- **Komut Paleti**, Ctrl+Shift+P: adıyla bütün komutlar

<a id="shaders"></a>

## Shader'lar

Shader dosyaları (`.glsl`, `.vert`, `.frag` ve benzerleri), Glist Engine'in `VERTEX`, `FRAGMENT`, `GLES` ve `VULKAN` bloklarıyla birlikte GLSL olarak renklendirilir. GLSL'in yerleşik adları yazarken tamamlanır.

glslangValidator kuruluysa hataların altı yazarken çizilir. Stüdyo, dosyayı önce motorun kendi shader ön işlemcisinden geçirir, sonra motorun derlediği her biçimde denetler: bloğu bulunan her aşamayı masaüstü OpenGL için, ilgili blokları varsa OpenGL ES ve Vulkan için de. [glslangValidator nereden gelir? (İngilizce)](../README.md#other-tools-it-uses)

<a id="images-and-sprite-sheets"></a>

## Resimler ve sprite sayfaları

Resimler, sekmeye sığacak şekilde açılır. İçinde bir animasyonun kareleri bulunan bir resim, sprite sayfası olarak da açılır:

- Kareler resmin üzerinde işaretlenir ve animasyon yanında oynatılır. Kare boyutunu, kenar boşluğunu, aralığı ve hızı siz belirlersiniz.
- **Kodu Kopyala**, animasyonu `gImage::drawSub` ile çizen kodu verir.
- **Karelere Böl**, her kareyi resmin yanına ayrı bir dosya olarak yazar ve onları `gSpriteAnimation` ile oynatan kodu kopyalar.

<a id="3d-models-video-and-sound"></a>

## 3B modeller, video ve ses

- **3B modelleri** (en fazla 50 MB'lık `.gltf`, `.glb`, `.obj`, `.fbx`, `.dae`, `.stl`, `.ply` ve `.3ds`) döndürebilir, taşıyabilir, yakınlaştırabilir, tel kafes olarak görebilir ve animasyonlarını oynatabilirsiniz. Altında modelin nelerden oluştuğu yazar: ağlar, üçgenler, köşeler, malzemeler ve boyut.
- **Videolar** bir sekmede oynar. **Sesler** dalga biçimiyle gösterilir; istediğiniz yerden çalmak için dalgaya tıklayın. İkisini de tekrarlatabilir ve hızını değiştirebilirsiniz.

<a id="databases-and-translations"></a>

## Veritabanları ve çeviriler

SQLite veritabanları kendi sekmelerinde açılır.

Glist Engine'in `gLocalization` sınıfının okuduğu türden bir çeviri tablosu (bir `Key` sütunu ve her dil için bir sütun), dillerden oluşan bir tablo olarak açılır:

- Her dilin ne kadarının çevrildiğini ve nelerin eksik olduğunu görün.
- Metinleri yerinde yazın; anahtar ve dil ekleyin, yeniden adlandırın ya da silin.
- Kodunuzun `localizeWord("...")` ile aradığı ama tabloda olmayan anahtarları tek seferde ekleyin.
- Motorun yanlış okuyacağı şeyleri önceden öğrenin.

`assets/databases` içindeki bir veritabanı, yeni bir çeviri tablosu oluşturmayı önerir.

<a id="gui-designer"></a>

## Arayüz tasarımcısı

Adı `.glistui` ile biten bir dosya, tanımladığı pencere olarak açılır ve Glist Engine'in arayüzü nasıl çiziyorsa öyle görünür.

- **Denetimler**: düğme, metin, metin kutusu, onay kutusu, kaydırıcı, anahtar, ilerleme çubuğu, sayı kutusu, liste kutusu ve seçenek düğmeleri.
- **Yerleşim**: pencere, yuvalardan oluşan bir ızgaradır. Her yuvaya bir denetim ya da başka bir ızgara (yerleşim) konur. Denetimi bir yuvaya sürükleyin ya da önce denetime, sonra yuvaya tıklayın. Ayarları pencerenin yanında görünür.
- **Kod**: her değişiklik kaydedilir ve tasarımın yanına, pencereyi `gGUIFrame`, `gGUISizer` ve `gGUI` denetimleriyle kuran bir C++ başlık dosyası yazılır. **Kullanım Kodunu Kopyala**, bir tuvalde gereken satırları verir: başlık dosyasını eklemek, `setup(root)` çağırmak ve olayları denetimlerin `getId()` değerleriyle ayırt etmek.

Başlık dosyası adını tasarımın sınıfından alır. Aynı adda, elle yazdığınız bir başlık dosyası varsa stüdyo ona dokunmaz ve bunu size söyler.

<a id="build-and-run"></a>

## Derleme ve çalıştırma

Başlık çubuğundan ya da Çalıştır menüsünden derleyin (Ctrl+Shift+B), çalıştırın (F5) ve durdurun (Shift+F5). Çıktı, yazıldığı anda görünür; içindeki bir dosya konumuna tıklamak o dosyayı ilgili satırda açar.

- Programın argümanları Ayarlar > Çalıştır ve Hata Ayıkla, ortam değişkenleri Ayarlar > Ortam bölümündedir.
- Ayarlar > Derleme bölümünde **Tüm hedefleri göster** açıksa Çalıştır'ın yanındaki listede, motorun ve eklentilerinkiler dahil bütün CMake hedefleri yer alır. Derle, Çalıştır ve Hata Ayıkla seçtiğiniz hedefi kullanır.

<a id="build-cache"></a>

## Derleme önbelleği

Her proje, motoru ve eklentilerini kendisi için derler. Önbellek sayesinde bunlar bir kez derlenir, sonra her projede ve Temiz Derleme'de yeniden kullanılır. Bir projenin kendi dosyaları başka bir projeyle asla paylaşılmaz.

Önbellek baştan açıktır. İlk derleme, yaklaşık 2 MB olan [ccache](https://ccache.dev)'i indirir; önbellek Glist Studio'nun klasöründe en fazla 1 GB yer kaplar. Ayarlar > Derleme bölümünden kapatabilir, Yardım > IDE'yi Onar ile boşaltabilirsiniz. Web derlemeleri önbelleği kullanmaz.

<a id="debugger"></a>

## Hata ayıklayıcı

Kesme noktası koymak için satır numarasının yanına tıklayın, sonra F6'ya basın. Program duraklatılmışken:

- Fonksiyonların üzerinden geçin, içine girin, dışına çıkın; değişkenleri ve çağrı yığınını görün.
- Değerini görmek için bir değişkenin üzerine gelin; yapılar (struct) ve işaretçiler ağaç olarak açılır.

Program çökerse hata ayıklayıcı, çökmenin olduğu satırda durur ve sinyalin ya da istisnanın adını söyler.

Windows'ta hata ayıklayıcıyı (GDB) stüdyo sizin için kurar. [macOS ve Linux'ta ne kullanılır? (İngilizce)](../README.md#other-tools-it-uses)

<a id="profiling"></a>

## Profil çıkarma

Çalıştır > Tracy ile Profille, her karede zamanın nereye gittiğini gösterir. Projeyi Glist Engine'in [Tracy](https://github.com/wolfpld/tracy) desteğiyle, normal derlemeden ayrı olarak (`_build/Profile` içinde) derler ve Tracy'nin görüntüleyicisine bağlı olarak çalıştırır.

Stüdyo, motorunuza uygun görüntüleyiciyi ilk gerektiğinde ya da Ayarlar > Çalıştır ve Hata Ayıkla bölümünden indirir. Tracy her bilgisayar için bir görüntüleyici yayımlamaz; örneğin Intel işlemcili Mac'ler için yoktur.

<a id="run-in-the-browser"></a>

## Tarayıcıda çalıştırma

Çalıştır > Web Sürümünü Çalıştır, projeyi web için derler ve stüdyonun bir sekmesinde çalıştırır.

- Uygulamanın yazdırdıkları Çıktı panelinde görünür.
- Düğmelerle uygulamayı yeniden başlatabilir ya da tarayıcınızda açabilirsiniz.
- Önünde başka bir sekme varken duraklar, kendi sekmesi kapanınca durur.

Derleme, Emscripten'i ve gipWebGL eklentisini kullanır. İkisi de onayınızla kurulur; Emscripten, Glist Studio'nun klasöründe yaklaşık 1 GB yer kaplar. `EMSDK` değişkeninin gösterdiği ya da Glist'in klasöründeki bir Emscripten de kullanılır. Eklenti yalnızca bu derlemeye, `_build/Web` içinde eklenir; projeniz olduğu gibi kalır.

<a id="share-online"></a>

## Çevrimiçi Paylaş

Çalıştır > Çevrimiçi Paylaş, web sürümüne herkese açık bir bağlantı verir. Başkaları uygulamanızı hiçbir şey indirmeden bilgisayarda ya da telefonda deneyebilir.

1. Sekme, hiçbir şey internete açılmadan önce paylaşmanın ne anlama geldiğini söyler.
2. Paylaşmaya Başla, uygulamayı derler; ardından bağlantıyı ve telefonun kamerasıyla okutabileceğiniz bir kodu gösterir.
3. Paylaşmayı Durdur'a tıklamak ya da sekmeyi kapatmak paylaşımı bitirir.

Bilmeniz gerekenler:

- Bu özellik deneme içindir. Adres her seferinde yenidir; uygulama sizin bilgisayarınızdan, yalnızca Glist Studio açıkken çalışır.
- Bağlantıya sahip herkes, siz durdurana kadar uygulamayı açabilir. Yalnızca uygulama sayfasının ve dosyalarının bir kopyası paylaşılır, bilgisayardaki başka hiçbir şey paylaşılmaz. Stüdyo, bağlantıyı göstermeden önce onun yalnızca oraya gittiğini denetler.
- Web sürümünü yeniden çalıştırırsanız aynı bağlantı yeni sürümü verir.
- Bağlantı [Cloudflare'in hızlı tünellerinden](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) gelir ve hesap gerektirmez. İlk seferde 20 ile 56 MB arasındaki Cloudflare CLI ([cloudflared](https://github.com/cloudflare/cloudflared)) kurulur.

Sürekli çevrimiçi kalacak bir şey için [web sürümünü dışa aktarın](#export-for-the-web).

<a id="export"></a>

## Dışa aktarma

Çalıştır > Dışa Aktar, projenin `_export` klasöründe başkalarına verebileceğiniz bir çıktı hazırlar. Nerede çalışacağını seçin:

| Hedef | Ne elde edersiniz? | Ne gerekir? |
| --- | --- | --- |
| [Windows, macOS ya da Linux](#export-for-this-computer) | Gereken her şeyle birlikte uygulama ve onun bir `.zip` ya da `.tar.gz` dosyası | O sistemi kullanan bir bilgisayar |
| [Web](#export-for-the-web) | Yüklemeye hazır bir sayfa | Emscripten ve gipWebGL |
| [Android](#export-for-android) | Bir `.apk` ve Google Play için bir `.aab` | Android Studio'nun araçları ve gipAndroid |
| [iOS](#export-for-ios) | Simülatör, kendi cihazlarınız ya da App Store için bir uygulama | Xcode kurulu bir Mac ve gipIOS |

Bir formda uygulamanın adını, kimliğini, sürümünü, derleme numarasını ve simgesini belirlersiniz; bunlar projenin `export.json` dosyasında saklanır. Dışa aktarma ayrı bir yerde derlenir, normal derlemeniz olduğu gibi kalır.

<a id="export-for-this-computer"></a>

### Bu bilgisayar için dışa aktarma

Mac'te bir `.app`, Windows ve Linux'ta programın bulunduğu bir klasör ve bunların bir `.zip` dosyasını (Linux'ta `.tar.gz`) elde edersiniz. Assets dosyaları ve uygulama ile eklentilerinin yüklediği, sistemin parçası olmayan bütün kütüphaneler içindedir. Program nasıl açılırsa açılsın dosyalarını bulur.

Başka bir sisteme aktarmak için projeyi o sistemdeki Glist Studio'da açın.

<a id="export-for-every-mac"></a>

### Bütün Mac'ler için dışa aktarma

Mac'te dışa aktarılan bir uygulama, macOS 12 ve sonrasında hem Intel hem Apple silicon işlemcili Mac'lerde çalışır.

Homebrew ya da MacPorts'un kurduğu kütüphaneler yalnızca bulundukları Mac'e uygundur. Bu yüzden stüdyo ilk seferde, [MacPorts](https://www.macports.org)'un iki işlemci için hazır paketlerini ve [MoltenVK](https://github.com/KhronosGroup/MoltenVK)'yi indirir (yaklaşık 110 MB), her paketteki MacPorts imzasını denetler ve ikisini birleştirir. MacPorts'un kurulu olması gerekmez.

Bir eklentinin kütüphanesi yalnızca tek bir işlemci içinse stüdyo hangisi olduğunu söyler ve bunun yerine sizinki gibi Mac'ler için dışa aktarabilir.

<a id="export-for-the-web"></a>

### Web için dışa aktarma

[Web Sürümünü Çalıştır](#run-in-the-browser) ile hazırlanan sayfayı, itch.io gibi bir siteye yüklemeye hazır olarak elde edersiniz.

<a id="export-for-android"></a>

### Android için dışa aktarma

Telefonlara yükleyebileceğiniz bir `.apk` elde edersiniz. Kendi anahtarınızla imzalarsanız Google Play için bir `.aab` da hazırlanır.

- Forma telefonun nasıl tutulacağı, durum çubuğu, uygulamanın isteyebileceği izinler ve anahtar eklenir. Anahtarı stüdyo oluşturabilir. Anahtarın dosyasını ve takma adını bu bilgisayarda hatırlar, parolasını asla saklamaz.
- Uygulama, gipAndroid eklentisi üzerinden Google'ın kendi araçlarıyla, yani Android Studio'nun kurduklarıyla derlenir. NDK gibi eksik parçaları ilk seferde Gradle indirir.
- `_build/Android`, Android Studio'nun da açabildiği bir Gradle projesidir.

<a id="export-for-ios"></a>

### iOS için dışa aktarma

Xcode kurulu bir Mac'te üç seçenekten birini seçin:

- **Bu Mac'teki bir simülatör**: uygulama hemen orada başlar.
- **Kendi iPhone ve iPad'lerim**: takımınıza kayıtlı cihazlar için bir `.ipa`.
- **App Store ve TestFlight**: bir `.ipa` ve Xcode'un yükleyeceği bir arşiv. Ücretli Apple Developer Program üyeliği gerekir.

Forma ekran yönü, durum çubuğu, uygulamanın kamerayı, mikrofonu ya da konumu ne için kullandığı ve uygulamayı imzalayan takım eklenir. Uygulama, gipIOS eklentisi üzerinden `_build/iOS` içindeki bir Xcode projesinde derlenir; bir düğme bu projeyi Xcode'da açar.

<a id="after-an-export"></a>

### Dışa aktardıktan sonra

Bir sekme neyin hazırlandığını, nerede çalışmayacağını ve sırada ne olduğunu söyler. Her adımın bir düğmesi vardır:

- **Simülatör uygulaması**: kendi iPhone'unuz ya da TestFlight için dışa aktarın.
- **App Store derlemesi**: yüklemeyi yapan Xcode Organizer'da açın.
- **`.apk`**: kabloyla bağlı telefonlara yükleyin.
- **`.aab`**: Play Console'u açın.
- **Web sürümü**: bir süreliğine çevrimiçi paylaşın ya da itch.io'ya koyun.

Dışa Aktar penceresinden bu sekmeye sonra da dönebilirsiniz. Mağazalar her derleme numarasını yalnızca bir kez kabul ettiğinden, pencere daha önce bir mağazaya gönderilmiş numarayı da fark eder.

<a id="git"></a>

## Git

Git araçları, siz Ayarlar > Git bölümünden açana kadar kapalıdır. Düzeni JetBrains IDE'lerindeki gibidir:

- gezginin yanında bir Commit görünümü, düzenleyicide dosya farkları
- grafiğiyle birlikte commit geçmişi, dallar, uzak depolar ve saklananlar (stash)
- satırların yanında kimin yazdığı (blame) ve çakışma çözümü

Motorun ve eklentilerin kendi depolarında da çalışır. Gönderilmiş commit'ler ve korunan dallar yeniden yazılmaya karşı korunur.

<a id="terminal"></a>

## Terminal

Proje klasöründe ya da gezginin menüsündeki Şurada Göster ile istediğiniz klasörde bir terminal açılır. Derlemelerin bulduğu araçları o da bulur. Kabuğu Ayarlar > Ortam bölümünden seçebilirsiniz.

<a id="coding-agents"></a>

## Kodlama ajanları

Claude Code, Codex, Gemini CLI ve Antigravity, açık projede, Ajan sekmesinde çalışır. Siz Ayarlar > Ajanlar bölümünden açana kadar kapalıdırlar. Antigravity dışındakileri oradan kurabilirsiniz; Glist Studio'nun klasörüne kurulurlar ve bilgisayarda başka hiçbir şeyi değiştirmezler.

<a id="glist-engines-tools-for-agents"></a>

### Ajanlar için Glist Engine araçları

Claude Code, Codex ve Gemini CLI, Glist kodunu tahminle yazmasınlar diye Glist Engine'in kendi araçlarını alır:

- bir Glist uygulamasının nasıl düzenlendiğini ve yazıldığını anlatan bir kılavuz
- motorun kendi başlık dosyalarından aranan ve okunan sınıflar ve fonksiyonlar
- motorun örnek uygulamaları, kurulu ve kullanılan eklentiler
- açık proje ve her hatanın dosyasını ve satırını bildiren bir derleme
- düzenleyicide görünenler: öndeki dosya, imleç, seçili satırlar ve açık sekmeler; böylece "bu fonksiyon" demeniz yeter, kod yapıştırmanız gerekmez

Ajan sekmesinden başlatıldıklarında bu araçları kendiliğinden alırlar ve kendi ayarları değişmez. Gemini CLI için bunun olması, onu Glist Studio'nun kurmuş olmasına bağlıdır. Ayarlar > Ajanlar bölümünden kapatabilirsiniz.

<a id="using-the-tools-elsewhere"></a>

### Araçları başka yerde kullanma

Bu araçlar, yalnızca Node.js 18 ya da sonrasını gerektiren bir MCP sunucusudur: `mcp/glist-mcp.js`. Glist Studio, başka MCP istemcileri için klasöründe bir kopyasını tutar (`~/dev/glist/GlistStudio`, Windows'ta `C:\dev\glist\GlistStudio`). Örneğin Claude Code ile:

```sh
claude mcp add glist -- node ~/dev/glist/GlistStudio/mcp/glist-mcp.js
```

Bir projenin klasöründen başlatıldığında motoru ve eklentileri yanında bulur. Başka yerlerdelerse `GLIST_PROJECT`, `GLIST_ENGINE`, `GLIST_PLUGINS`, `GLIST_CMAKE` ve `GLIST_GENERATOR` değişkenleriyle belirtin. Düzenleyicide görünenler yalnızca `GLIST_EDITOR` ile gelir; bu, Glist Studio'nun kendi başlattığı bir ajan çalışırken bilgileri yazdığı dosyadır.

<a id="plugins"></a>

## Eklentiler

Eklentiler görünümü, GlistPlugins'in eklentilerini ve AITIAL'in OpenWhiz'ini listeler.

- Bir tıkla eklentiyi `glistplugins` içine kurar, bir tıkla da projeye eklersiniz. README dosyasını okumak için eklentiye tıklayın.
- Yeni sürümler çıktıkça güncelleme önerilir. Bir eklentide kendi yaptığınız değişiklikler, saklananlarda (stash) ya da bir dalda korunur.

Stüdyo kendi hata ayıklayıcısını kurduğu için gipDebug listede yoktur.

<a id="plugin-sources"></a>

### Eklenti kaynakları

Eklentiler görünümündeki + ile kendi kaynağınızı ekleyebilirsiniz: GitHub'daki ya da bir GitLab sunucusundaki bir kullanıcı, bir grup ya da tek bir proje. Bir kullanıcının ya da grubun yalnızca adı `gip` ile başlayan projeleri listelenir. Diğerleri gibi kurulur ve güncellenirler.

Oturum açmayı gerektiren bir GitLab sunucusu, `read_api` ve `read_repository` izinlerine sahip bir erişim belirteciyle okunur. Belirteci Git'in kimlik bilgisi deposu saklar; belirteç hiçbir zaman bir Glist Studio dosyasına, bir komut satırına ya da bir eklentinin Git ayarlarına yazılmaz.

<a id="glist-engine"></a>

## Glist Engine

- **Kurulum**: Glist Engine yoksa stüdyo onu, motorun kendi kurulum programıyla kurar.
- **Güncelleme**: motor görünümü, projenin kullandığı motoru, dalını, commit'ini ve GlistEngine'deki yeni commit'leri gösterir; bunları tek tıkla alırsınız. Kendi değişiklikleriniz korunur.
- **Fork'lar**: kendi fork'unuzdan klonlanmış bir motora ya da eklentiye, güncelleme alabilmesi için asıl depo `upstream` adıyla eklenir.

<a id="languages-themes-and-scale"></a>

## Diller, temalar ve ölçek

- Stüdyo Türkçe, İngilizce ve Fransızca kullanılabilir. Git'in ve derleyicilerin mesajları da, çevirileri varsa aynı dilde gelir.
- Temalar ve yazı tipleri Ayarlar > Görünüm bölümündedir; VS Code temalarını da içe aktarabilirsiniz.
- Ayarlar > Genel bölümündeki ölçek, projeksiyon için her şeyi %300'e kadar büyütür.

<a id="updates-and-downloads"></a>

## Güncellemeler ve indirmeler

- Glist Studio kendini günceller: yeni sürümü arka planda indirir ve yeniden başlatıldığında kurar. Ayarlar > Genel bölümünden bunu kapatabilir ya da önizlemeleri de alabilirsiniz; önizlemeler, yeni bir sürümden önce her değişiklikten derlenir.
- Güncelleme, eklenti ya da Emscripten gibi indirilen her şeyin, bitene kadar köşede duran ve ne kadar ilerlediğini gösteren bir bildirimi vardır. Bildirimi gizlerseniz indirme arka planda sürer.
- ccache, cloudflared ya da Tracy'nin görüntüleyicisi gibi, stüdyonun çalıştırmak için indirdiği programlar kullanılmadan önce sağlama toplamıyla (checksum) denetlenir.

<a id="repair-ide"></a>

## IDE'yi Onar

Yardım > IDE'yi Onar, sorun olabilecek yerleri denetler ve düzeltebildiklerini düzeltir: yanıt vermeyen arka plan işleri, durmuş kod yardımı ya da Git'in geride bıraktığı bir kilit. İsterseniz derleme önbelleğini boşaltır, geri kalanlar için de ne yapmanız gerektiğini söyler.

<a id="microsoft-defender"></a>

## Microsoft Defender

Windows'ta Microsoft Defender, derlemenin yazdığı her dosyayı okur ve bu, derlemeleri yavaşlatır. Stüdyo ona Glist klasörüne dokunmamasını söyleyebilir. Bunu ilk derlemeden sonra ve Ayarlar > Derleme bölümünde önerir.

Windows yönetici onayı ister. Çalışacak komut önce gösterilir ve bilgisayardan sorumlu kişiye iletilmek üzere kopyalanabilir. Aynı yerden geri alabilirsiniz.
