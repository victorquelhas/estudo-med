use std::fs;
use std::io::Read;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

/// Arquivo do banco de questões, ao lado do estudo.db. Não vai para o repositório.
const BANCO_QUESTOES: &str = "questoes.db";

/// Endereço do banco local. O arquivo fica na pasta de dados do app
/// (no Mac: ~/Library/Application Support/med.estudo.app/estudo.db).
pub const DB_URL: &str = "sqlite:estudo.db";

pub fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "semestres, materias e topicos",
        sql: include_str!("../migrations/0001_semestre_topicos.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 2,
        description: "provas-alvo e analises de incidencia",
        sql: include_str!("../migrations/0002_provas_alvo.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 3,
        description: "tentativas",
        sql: include_str!("../migrations/0003_tentativas.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 4,
        description: "flashcards",
        sql: include_str!("../migrations/0004_flashcards.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 5,
        description: "ajustes de questoes e cards por materia",
        sql: include_str!("../migrations/0005_materia_ajustes.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 6,
        description: "questoes tiradas do estudo de um tema",
        sql: include_str!("../migrations/0006_tema_questoes.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 7,
        description: "biblioteca de materiais e resumos",
        sql: include_str!("../migrations/0007_biblioteca.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 8,
        description: "escolha de questoes por semestre",
        sql: include_str!("../migrations/0008_escopo_estudo.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 9,
        description: "horarios das aulas",
        sql: include_str!("../migrations/0009_horarios.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 10,
        description: "erros reportados nas questoes",
        sql: include_str!("../migrations/0010_reportes.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 11,
        description: "questoes erradas que voltam em intervalos espacados",
        sql: include_str!("../migrations/0011_revisao_questoes.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 12,
        description: "curriculo: codigo da disciplina nas materias e presets de periodo",
        sql: include_str!("../migrations/0012_curriculo.sql"),
        kind: MigrationKind::Up,
    },
    Migration {
        version: 13,
        description: "videoaulas: quanto foi visto, opinioes e aulas escondidas",
        sql: include_str!("../migrations/0013_videoaulas.sql"),
        kind: MigrationKind::Up,
    }]
}

/// Programa externo (curl, open, explorer). No Windows, sem abrir janela de console.
fn comando(prog: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut c = std::process::Command::new(prog);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// Roda o curl. No Windows, o curl do sistema (Schannel) recusa a conexão quando não consegue
/// checar se o certificado foi revogado, o que acontece com antivírus que inspecionam HTTPS e em
/// algumas redes de faculdade/hospital. Nesse caso tenta de novo sem essa checagem.
fn rodar_curl(args: &[&std::ffi::OsStr]) -> std::io::Result<std::process::Output> {
    let saida = comando("curl").args(args).output()?;
    #[cfg(target_os = "windows")]
    {
        let erro = String::from_utf8_lossy(&saida.stderr).to_lowercase();
        if !saida.status.success() && (erro.contains("revocation") || erro.contains("0x80092012") || erro.contains("0x80092013")) {
            return comando("curl").arg("--ssl-no-revoke").args(args).output();
        }
    }
    Ok(saida)
}

/// Abre um link ou arquivo com o programa padrão do sistema (navegador, leitor de PDF, etc.).
/// No Windows chama o ShellExecuteW direto, como um duplo clique. O explorer.exe não serve:
/// com links que têm "?", "&" ou "%", ou arquivos com vírgula no nome, ele abre a pasta Documentos.
fn abrir_no_sistema(alvo: &std::ffi::OsStr) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let largo = |s: &std::ffi::OsStr| s.encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let verbo = largo(std::ffi::OsStr::new("open"));
        let arquivo = largo(alvo);
        let r = unsafe {
            ShellExecuteW(std::ptr::null_mut(), verbo.as_ptr(), arquivo.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL)
        };
        // Valores até 32 são códigos de erro.
        if (r as isize) <= 32 { return Err(format!("Não consegui abrir (erro {} do Windows).", r as isize)); }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let prog = "open";
        #[cfg(not(target_os = "macos"))]
        let prog = "xdg-open";
        comando(prog).arg(alvo).spawn().map_err(|e| format!("Não consegui abrir: {e}"))?;
        Ok(())
    }
}

fn caminho_banco(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(BANCO_QUESTOES))
}

/// O banco de questões já foi instalado?
#[tauri::command]
fn banco_instalado(app: tauri::AppHandle) -> Result<bool, String> {
    Ok(caminho_banco(&app)?.exists())
}

/// Copia o arquivo SQLite escolhido pelo usuário para a pasta do app.
/// Confere o cabeçalho para não aceitar outro tipo de arquivo.
#[tauri::command]
fn instalar_banco(app: tauri::AppHandle, origem: String) -> Result<u64, String> {
    let mut cab = [0u8; 16];
    fs::File::open(&origem)
        .and_then(|mut f| f.read_exact(&mut cab))
        .map_err(|e| format!("Não consegui ler o arquivo: {e}"))?;
    if &cab != b"SQLite format 3\0" {
        return Err("Esse arquivo não é um banco SQLite (questoes.sqlite).".into());
    }
    let destino = caminho_banco(&app)?;
    let temp = destino.with_extension("db.novo");
    let bytes = fs::copy(&origem, &temp).map_err(|e| format!("Falha ao copiar: {e}"))?;
    fs::rename(&temp, &destino).map_err(|e| format!("Falha ao gravar: {e}"))?;
    // Se houver uma pasta imagens/ ao lado do banco escolhido, ela vem junto (figuras das questões).
    if let Some(pasta) = std::path::Path::new(&origem).parent().map(|p| p.join("imagens")) {
        if pasta.is_dir() {
            let alvo = destino.parent().ok_or("pasta do banco")?.join("imagens");
            copiar_pasta(&pasta, &alvo).map_err(|e| format!("Falha ao copiar as imagens: {e}"))?;
        }
    }
    Ok(bytes)
}

fn copiar_pasta(de: &std::path::Path, para: &std::path::Path) -> std::io::Result<()> {
    fs::create_dir_all(para)?;
    for item in fs::read_dir(de)? {
        let item = item?;
        let destino = para.join(item.file_name());
        if item.file_type()?.is_dir() { copiar_pasta(&item.path(), &destino)?; } else { fs::copy(item.path(), destino)?; }
    }
    Ok(())
}

/// Lê uma figura de questão guardada em imagens/ ao lado do banco (quando o banco não traz os bytes).
#[tauri::command]
fn ler_imagem_banco(app: tauri::AppHandle, caminho: String) -> Result<tauri::ipc::Response, String> {
    let valido = caminho.starts_with("imagens/")
        && !caminho.contains("..")
        && caminho.chars().all(|c| c.is_ascii_alphanumeric() || "/_-.".contains(c));
    if !valido { return Err("Caminho de imagem inválido.".into()); }
    let base = caminho_banco(&app)?;
    let arquivo = base.parent().ok_or("pasta do banco")?.join(&caminho);
    fs::read(arquivo).map(tauri::ipc::Response::new).map_err(|e| format!("Imagem não encontrada: {e}"))
}

/// Lê um arquivo escolhido pelo usuário na janela de abrir (importar .apkg).
#[tauri::command]
fn ler_arquivo(caminho: String) -> Result<tauri::ipc::Response, String> {
    fs::read(&caminho).map(tauri::ipc::Response::new).map_err(|e| format!("Não consegui ler: {e}"))
}

/// Grava um arquivo escolhido pelo usuário na janela de salvar (exportar .apkg).
#[tauri::command]
fn salvar_arquivo(caminho: String, dados: Vec<u8>) -> Result<(), String> {
    fs::write(&caminho, dados).map_err(|e| format!("Não consegui salvar: {e}"))
}

fn pasta_biblioteca(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("biblioteca");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Só o nome do arquivo, sem pastas (o front nunca manda um caminho para dentro da biblioteca).
fn nome_seguro(nome: &str) -> Result<String, String> {
    let n = std::path::Path::new(nome).file_name().and_then(|x| x.to_str()).ok_or("Nome de arquivo inválido.")?;
    if n.is_empty() || n.starts_with('.') { return Err("Nome de arquivo inválido.".into()); }
    Ok(n.to_string())
}

/// Copia um arquivo para a biblioteca do app. Devolve o nome guardado e o tamanho.
#[tauri::command]
fn guardar_material(app: tauri::AppHandle, origem: String) -> Result<(String, u64), String> {
    let dir = pasta_biblioteca(&app)?;
    let base = nome_seguro(&origem)?;
    let mut nome = base.clone();
    let mut n = 2;
    while dir.join(&nome).exists() {
        let p = std::path::Path::new(&base);
        let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("arquivo");
        nome = match p.extension().and_then(|x| x.to_str()) { Some(ext) => format!("{stem} ({n}).{ext}"), None => format!("{stem} ({n})") };
        n += 1;
    }
    let bytes = fs::copy(&origem, dir.join(&nome)).map_err(|e| format!("Não consegui copiar: {e}"))?;
    Ok((nome, bytes))
}

/// Guarda na biblioteca um arquivo arrastado para a janela (bytes crus; nome no cabeçalho "nome", em URI encoding).
#[tauri::command]
fn guardar_material_bytes(app: tauri::AppHandle, request: tauri::ipc::Request) -> Result<(String, u64), String> {
    let tauri::ipc::InvokeBody::Raw(dados) = request.body() else { return Err("Envio inválido.".into()) };
    let nome_cod = request.headers().get("nome").and_then(|v| v.to_str().ok()).ok_or("Falta o nome do arquivo.")?;
    let nome = percent_decode(nome_cod);
    let dir = pasta_biblioteca(&app)?;
    let base = nome_seguro(&nome)?;
    let mut final_ = base.clone();
    let mut n = 2;
    while dir.join(&final_).exists() {
        let p = std::path::Path::new(&base);
        let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("arquivo");
        final_ = match p.extension().and_then(|x| x.to_str()) { Some(ext) => format!("{stem} ({n}).{ext}"), None => format!("{stem} ({n})") };
        n += 1;
    }
    fs::write(dir.join(&final_), dados).map_err(|e| format!("Não consegui gravar: {e}"))?;
    Ok((final_, dados.len() as u64))
}

fn pasta_midia(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("midia");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Guarda uma imagem de flashcard (corpo cru, nome no cabeçalho "nome"). Mesmo nome = mesmo arquivo, como no Anki.
#[tauri::command]
fn guardar_midia(app: tauri::AppHandle, request: tauri::ipc::Request) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(dados) = request.body() else { return Err("Envio inválido.".into()) };
    let nome_cod = request.headers().get("nome").and_then(|v| v.to_str().ok()).ok_or("Falta o nome do arquivo.")?;
    let nome = nome_seguro(&percent_decode(nome_cod))?;
    fs::write(pasta_midia(&app)?.join(&nome), dados).map_err(|e| format!("Não consegui gravar a imagem: {e}"))?;
    Ok(nome)
}

/// Lê uma imagem de flashcard.
#[tauri::command]
fn ler_midia(app: tauri::AppHandle, nome: String) -> Result<tauri::ipc::Response, String> {
    let caminho = pasta_midia(&app)?.join(nome_seguro(&nome)?);
    fs::read(caminho).map(tauri::ipc::Response::new).map_err(|e| format!("Imagem não encontrada: {e}"))
}

/// Baixa uma imagem da internet (quando se cola só o endereço da imagem, por exemplo do Google).
#[tauri::command]
fn baixar_imagem(url: String) -> Result<tauri::ipc::Response, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("Endereço inválido.".into()); }
    let args = ["-sSfL", "--max-time", "20", "--max-filesize", "20000000", "-A", "Mozilla/5.0", "--", &url];
    let saida = rodar_curl(&args.map(std::ffi::OsStr::new))
        .map_err(|e| format!("Não consegui baixar: {e}"))?;
    if !saida.status.success() || saida.stdout.is_empty() { return Err("Não consegui baixar a imagem.".into()); }
    Ok(tauri::ipc::Response::new(saida.stdout))
}

/// Imagem da área de transferência do sistema, em PNG (quando o colar do navegador vem sem a imagem).
/// Devolve vazio se não houver imagem copiada.
#[tauri::command]
fn imagem_copiada() -> Result<tauri::ipc::Response, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    let Ok(img) = cb.get_image() else { return Ok(tauri::ipc::Response::new(Vec::new())) };
    let mut saida = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut saida, img.width as u32, img.height as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(&img.bytes).map_err(|e| e.to_string())?;
    }
    Ok(tauri::ipc::Response::new(saida))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) { out.push(v); i += 3; continue; }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Lê um arquivo da biblioteca (para extrair o texto de PDFs).
#[tauri::command]
fn ler_material(app: tauri::AppHandle, nome: String) -> Result<tauri::ipc::Response, String> {
    let caminho = pasta_biblioteca(&app)?.join(nome_seguro(&nome)?);
    fs::read(caminho).map(tauri::ipc::Response::new).map_err(|e| format!("Não consegui ler: {e}"))
}

/// Abre o arquivo no app padrão do sistema (Preview no Mac, o leitor de PDF no Windows, etc.).
#[tauri::command]
fn abrir_material(app: tauri::AppHandle, nome: String) -> Result<(), String> {
    let caminho = pasta_biblioteca(&app)?.join(nome_seguro(&nome)?);
    if !caminho.exists() { return Err("O arquivo não está mais na biblioteca.".into()); }
    abrir_no_sistema(caminho.as_os_str())
}

// ---------- Player das videoaulas ----------
// O YouTube só aceita o player embutido numa página http(s) que ele consiga identificar (sem isso, erro 153).
// A janela do app é tauri://, então um servidorzinho local, só em 127.0.0.1, entrega a página do player
// (public/player.html) e a janela a abre num iframe. Ele não serve mais nada.

const PAGINA_PLAYER: &str = include_str!("../../public/player.html");
static PORTA_PLAYER: std::sync::OnceLock<u16> = std::sync::OnceLock::new();

fn iniciar_servidor_player() {
    use std::io::Write;
    let Ok(ouvinte) = std::net::TcpListener::bind("127.0.0.1:0") else { return };
    let Ok(endereco) = ouvinte.local_addr() else { return };
    let _ = PORTA_PLAYER.set(endereco.port());
    std::thread::spawn(move || {
        for conexao in ouvinte.incoming() {
            let Ok(mut c) = conexao else { continue };
            let _ = c.set_read_timeout(Some(std::time::Duration::from_secs(5)));
            let mut buf = [0u8; 4096];
            let n = c.read(&mut buf).unwrap_or(0);
            let pedido = String::from_utf8_lossy(&buf[..n]);
            let caminho = pedido.split_whitespace().nth(1).unwrap_or("");
            let resposta = if pedido.starts_with("GET ") && (caminho == "/player.html" || caminho.starts_with("/player.html?")) {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nConnection: close\r\n\r\n{}",
                    PAGINA_PLAYER.len(), PAGINA_PLAYER
                )
            } else {
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
            };
            let _ = c.write_all(resposta.as_bytes());
        }
    });
}

/// Porta do servidor local do player (None se não subiu: o app oferece abrir no YouTube).
#[tauri::command]
fn porta_player() -> Option<u16> {
    PORTA_PLAYER.get().copied()
}

/// Abre um link no navegador padrão.
#[tauri::command]
fn abrir_link(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("Link inválido.".into()); }
    abrir_no_sistema(std::ffi::OsStr::new(&url))
}

/// Abre um PDF que o app acabou de salvar (simulado exportado).
#[tauri::command]
fn abrir_pdf(caminho: String) -> Result<(), String> {
    let p = std::path::Path::new(&caminho);
    if !p.is_file() || !caminho.to_lowercase().ends_with(".pdf") { return Err("Arquivo inválido.".into()); }
    abrir_no_sistema(p.as_os_str())
}

/// Apaga o arquivo da biblioteca.
#[tauri::command]
fn apagar_material(app: tauri::AppHandle, nome: String) -> Result<(), String> {
    let caminho = pasta_biblioteca(&app)?.join(nome_seguro(&nome)?);
    if caminho.exists() { fs::remove_file(caminho).map_err(|e| e.to_string())?; }
    Ok(())
}

// ---------- Atualização do banco de questões pela internet ----------
// O banco novo é baixado ao lado do atual (questoes.db.baixando), conferido e guardado como
// questoes.db.pendente. Na próxima abertura do app, antes de qualquer conexão, ele substitui o atual.

/// Lê um arquivo de texto pequeno da internet (a versão do banco, o catálogo de videoaulas).
#[tauri::command]
async fn ler_texto_url(url: String) -> Result<String, String> {
    if !url.starts_with("https://") { return Err("O link precisa começar com https://".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let args = ["-sSfL", "--max-time", "20", "--max-filesize", "2000000", "--", &url];
        let saida = rodar_curl(&args.map(std::ffi::OsStr::new))
            .map_err(|e| format!("Não consegui acessar o link: {e}"))?;
        if !saida.status.success() { return Err("Não consegui ler a versão. Confira o link e a internet.".to_string()); }
        Ok(String::from_utf8_lossy(&saida.stdout).into_owned())
    }).await.map_err(|e| e.to_string())?
}

/// Baixa o banco novo. Devolve o tamanho em bytes. Só fica valendo quando o app reinicia.
#[tauri::command]
async fn baixar_banco(app: tauri::AppHandle, url: String) -> Result<u64, String> {
    if !url.starts_with("https://") { return Err("O link precisa começar com https://".into()); }
    let destino = caminho_banco(&app)?;
    let baixando = destino.with_extension("db.baixando");
    let pendente = destino.with_extension("db.pendente");
    tauri::async_runtime::spawn_blocking(move || {
        let _ = fs::remove_file(&baixando);
        let args = ["-sSfL".as_ref(), "--retry".as_ref(), "2".as_ref(), "--max-time".as_ref(), "3600".as_ref(), "-o".as_ref(), baixando.as_os_str(), "--".as_ref(), url.as_ref()];
        let saida = rodar_curl(&args)
            .map_err(|e| format!("Não consegui baixar: {e}"))?;
        if !saida.status.success() {
            let _ = fs::remove_file(&baixando);
            return Err(format!("O download falhou: {}", String::from_utf8_lossy(&saida.stderr).trim()));
        }
        let mut cab = [0u8; 16];
        let ok = fs::File::open(&baixando).and_then(|mut f| f.read_exact(&mut cab)).is_ok() && &cab == b"SQLite format 3\0";
        if !ok {
            let _ = fs::remove_file(&baixando);
            return Err("O link não devolveu um banco SQLite. No Drive, o arquivo precisa estar compartilhado com \"qualquer pessoa com o link\".".into());
        }
        let n = fs::metadata(&baixando).map(|m| m.len()).unwrap_or(0);
        fs::rename(&baixando, &pendente).map_err(|e| format!("Falha ao gravar: {e}"))?;
        Ok(n)
    }).await.map_err(|e| e.to_string())?
}

/// Troca o banco por um arquivo do computador com o app aberto: copia ao lado do atual como
/// questoes.db.pendente (vale ao reiniciar), junto com a pasta imagens/ se houver.
#[tauri::command]
async fn trocar_banco_por_arquivo(app: tauri::AppHandle, origem: String) -> Result<u64, String> {
    let destino = caminho_banco(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut cab = [0u8; 16];
        fs::File::open(&origem).and_then(|mut f| f.read_exact(&mut cab)).map_err(|e| format!("Não consegui ler o arquivo: {e}"))?;
        if &cab != b"SQLite format 3\0" { return Err("Esse arquivo não é um banco SQLite (questoes.sqlite).".to_string()); }
        let temp = destino.with_extension("db.copiando");
        let n = fs::copy(&origem, &temp).map_err(|e| format!("Falha ao copiar: {e}"))?;
        fs::rename(&temp, destino.with_extension("db.pendente")).map_err(|e| format!("Falha ao gravar: {e}"))?;
        if let Some(pasta) = std::path::Path::new(&origem).parent().map(|p| p.join("imagens")) {
            if pasta.is_dir() {
                let alvo = destino.parent().ok_or("pasta do banco")?.join("imagens");
                copiar_pasta(&pasta, &alvo).map_err(|e| format!("Falha ao copiar as imagens: {e}"))?;
            }
        }
        Ok(n)
    }).await.map_err(|e| e.to_string())?
}

/// Quantos bytes do banco já chegaram (para mostrar o andamento do download).
#[tauri::command]
fn banco_baixado_ate_agora(app: tauri::AppHandle) -> Result<u64, String> {
    let baixando = caminho_banco(&app)?.with_extension("db.baixando");
    Ok(fs::metadata(baixando).map(|m| m.len()).unwrap_or(0))
}

/// Põe o banco baixado no lugar do atual. Roda ao abrir o app, antes de o banco ser aberto.
fn aplicar_banco_pendente(app: &tauri::AppHandle) {
    let Ok(destino) = caminho_banco(app) else { return };
    let pendente = destino.with_extension("db.pendente");
    if !pendente.exists() { return; }
    for resto in ["db-wal", "db-shm"] { let _ = fs::remove_file(destino.with_extension(resto)); }
    if let Err(e) = fs::rename(&pendente, &destino) { eprintln!("não consegui aplicar o banco novo: {e}"); }
}

#[tauri::command]
fn reiniciar_app(app: tauri::AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| { aplicar_banco_pendente(app.handle()); iniciar_servidor_player(); Ok(()) })
        .invoke_handler(tauri::generate_handler![trocar_banco_por_arquivo, ler_texto_url, baixar_banco, banco_baixado_ate_agora, reiniciar_app, banco_instalado, instalar_banco, salvar_arquivo, ler_arquivo, guardar_material, ler_material, abrir_material, apagar_material, abrir_link, abrir_pdf, guardar_material_bytes, ler_imagem_banco, guardar_midia, ler_midia, baixar_imagem, imagem_copiada, porta_player])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o app");
}
