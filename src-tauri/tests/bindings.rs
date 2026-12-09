//! Guards against stale TypeScript bindings (plan D05).

use std::fs;

fn normalize(text: &str) -> String {
    text.replace("\r\n", "\n")
}

#[test]
fn checked_in_bindings_are_up_to_date() {
    let dir = tempfile::tempdir().unwrap();
    let fresh_path = dir.path().join("bindings.ts");
    lwh_lib::ipc::export_bindings(&fresh_path).unwrap();

    let fresh = normalize(&fs::read_to_string(&fresh_path).unwrap());
    let checked_in = fs::read_to_string(lwh_lib::ipc::bindings_path())
        .map(|text| normalize(&text))
        .unwrap_or_default();

    assert!(
        fresh == checked_in,
        "src/lib/backend/bindings.ts is stale – run `pnpm bindings` and commit the result"
    );
}
