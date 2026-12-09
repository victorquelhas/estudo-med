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
    }]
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
    Ok(bytes)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![banco_instalado, instalar_banco, salvar_arquivo, ler_arquivo])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o app");
}
