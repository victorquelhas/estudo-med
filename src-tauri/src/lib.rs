use tauri_plugin_sql::{Migration, MigrationKind};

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
    }]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o app");
}
