use url::Url;

pub const TITLEBAR_PREFIX: &str = "__gzchart_titlebar__:";
pub const TITLEBAR_INIT_SCRIPT: &str = include_str!("titlebar.js");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitlebarAction {
    StartDrag,
    Reload,
    Minimize,
    ToggleMaximize,
    Close,
    ResizeNorth,
    QueryState,
}

pub fn parse_action(raw: &str) -> Option<TitlebarAction> {
    let cmd = raw.strip_prefix(TITLEBAR_PREFIX)?;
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
