use url::Url;

pub const TITLEBAR_PREFIX: &str = "__gzchart_titlebar__:";
pub const TITLEBAR_INIT_SCRIPT: &str = include_str!("titlebar.js");

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TitlebarAction {
    StartDrag,
    Reload,
    Minimize,
    ToggleMaximize,
    Close,
    ResizeNorth,
    QueryState,
    NewWindow(Option<String>),
}

pub fn sanitize_window_query(raw: &str) -> Option<String> {
    if !raw.starts_with('?') || raw.len() > 256 || raw.contains("//") {
        return None;
    }
    if !raw.bytes().all(|b| {
        b.is_ascii_alphanumeric()
            || matches!(b, b'?' | b'_' | b'-' | b'=' | b'&' | b'%' | b'.' | b':' | b'+')
    }) {
        return None;
    }
    Some(raw.to_string())
}

pub fn build_window_url(base_url: &Url, query: Option<&str>) -> Url {
    let mut url = base_url.clone();
    if let Some(q) = query {
        url.set_query(q.strip_prefix('?'));
    }
    url
}

pub fn parse_action(raw: &str) -> Option<TitlebarAction> {
    let cmd = raw.strip_prefix(TITLEBAR_PREFIX)?;
    if cmd == "new_window" {
        return Some(TitlebarAction::NewWindow(None));
    }
    if let Some(q) = cmd.strip_prefix("new_window:") {
        return sanitize_window_query(q).map(|s| TitlebarAction::NewWindow(Some(s)));
    }
    match cmd {
        "start_drag" => Some(TitlebarAction::StartDrag),
        "reload" => Some(TitlebarAction::Reload),
        "minimize" => Some(TitlebarAction::Minimize),
        "toggle_maximize" => Some(TitlebarAction::ToggleMaximize),
        "close" => Some(TitlebarAction::Close),
        "resize_north" => Some(TitlebarAction::ResizeNorth),
        "query_state" => Some(TitlebarAction::QueryState),
        _ => None,
    }
}

pub fn is_allowed_titlebar_source(allowed_origin: &url::Origin, source_uri: &str) -> bool {
    if source_uri.starts_with("chrome-error://") || source_uri == "about:blank" {
        return true;
    }
    Url::parse(source_uri)
        .map(|u| &u.origin() == allowed_origin)
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_whitelisted_titlebar_actions_only() {
        assert_eq!(
            parse_action("__gzchart_titlebar__:start_drag"),
            Some(TitlebarAction::StartDrag)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:reload"),
            Some(TitlebarAction::Reload)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:minimize"),
            Some(TitlebarAction::Minimize)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:toggle_maximize"),
            Some(TitlebarAction::ToggleMaximize)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:close"),
            Some(TitlebarAction::Close)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:resize_north"),
            Some(TitlebarAction::ResizeNorth)
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:query_state"),
            Some(TitlebarAction::QueryState)
        );
        assert_eq!(parse_action("__gzchart_titlebar__:exec"), None);
        assert_eq!(parse_action("minimize"), None);
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window"),
            Some(TitlebarAction::NewWindow(None))
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window:?tab=ws-123"),
            Some(TitlebarAction::NewWindow(Some("?tab=ws-123".to_string())))
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window:?symbol=OANDA:XAUUSD&tf=5"),
            Some(TitlebarAction::NewWindow(Some(
                "?symbol=OANDA:XAUUSD&tf=5".to_string()
            )))
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window:https://evil.example"),
            None
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window://evil.example"),
            None
        );
        assert_eq!(
            parse_action("__gzchart_titlebar__:new_window:?tab=<script>"),
            None
        );
        let too_long = format!("__gzchart_titlebar__:new_window:?tab={}", "a".repeat(260));
        assert_eq!(parse_action(&too_long), None);
    }

    #[test]
    fn builds_same_origin_window_urls_safely() {
        let base = Url::parse("https://chart.154034.xyz/").unwrap();
        assert_eq!(
            build_window_url(&base, None).as_str(),
            "https://chart.154034.xyz/"
        );
        assert_eq!(
            build_window_url(&base, Some("?tab=ws-123")).as_str(),
            "https://chart.154034.xyz/?tab=ws-123"
        );
    }

    #[test]
    fn allows_same_origin_and_offline_fallback_sources_only() {
        let allowed = Url::parse("https://chart.154034.xyz").unwrap().origin();
        assert!(is_allowed_titlebar_source(
            &allowed,
            "https://chart.154034.xyz/?symbol=OANDA:XAUUSD"
        ));
        assert!(is_allowed_titlebar_source(
            &allowed,
            "chrome-error://chromewebdata/"
        ));
        assert!(is_allowed_titlebar_source(&allowed, "about:blank"));
        assert!(!is_allowed_titlebar_source(&allowed, "https://evil.example/"));
        assert!(!is_allowed_titlebar_source(&allowed, "http://chart.154034.xyz/"));
    }
}
