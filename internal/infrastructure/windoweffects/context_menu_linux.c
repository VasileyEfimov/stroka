//go:build desktop && linux && cgo

#include <webkit2/webkit2.h>

#if WEBKIT_CHECK_VERSION(2, 26, 0)
// Действие WebKit не зависит от языка меню. Идём с конца, чтобы индексы
// ещё не просмотренных пунктов оставались верными после удаления.
static void remove_emoji(WebKitContextMenu *menu) {
    for (guint n = webkit_context_menu_get_n_items(menu); n > 0; n--) {
        WebKitContextMenuItem *item = webkit_context_menu_get_item_at_position(menu, n - 1);
        if (webkit_context_menu_item_get_stock_action(item) == WEBKIT_CONTEXT_MENU_ACTION_INSERT_EMOJI) {
            webkit_context_menu_remove(menu, item);
            continue;
        }
        WebKitContextMenu *submenu = webkit_context_menu_item_get_submenu(item);
        if (submenu) remove_emoji(submenu);
    }
}

static gboolean filter_context_menu(WebKitWebView *view, WebKitContextMenu *menu,
                                    GdkEvent *event, WebKitHitTestResult *hit, gpointer unused) {
    remove_emoji(menu);
    return FALSE; // Остальные команды и показ меню остаются у WebKit.
}

static void attach_filter(GtkWidget *widget, gpointer unused) {
    if (WEBKIT_IS_WEB_VIEW(widget)) {
        // Повторная загрузка страницы не создаёт новый виджет WebView.
        if (!g_signal_handler_find(widget, G_SIGNAL_MATCH_FUNC, 0, 0, NULL, filter_context_menu, NULL))
            g_signal_connect(widget, "context-menu", G_CALLBACK(filter_context_menu), NULL);
    } else if (GTK_IS_CONTAINER(widget)) {
        gtk_container_foreach(GTK_CONTAINER(widget), attach_filter, NULL);
    }
}

static gboolean install_filter(gpointer unused) {
    GList *windows = gtk_window_list_toplevels();
    for (GList *w = windows; w; w = w->next)
        attach_filter(GTK_WIDGET(w->data), NULL);
    g_list_free(windows);
    return G_SOURCE_REMOVE;
}
#endif

void stroka_install_context_menu_filter(void) {
#if WEBKIT_CHECK_VERSION(2, 26, 0)
    // OnDomReady приходит из горутины Wails. Обходим виджеты в потоке GTK.
    g_idle_add_full(G_PRIORITY_DEFAULT, install_filter, NULL, NULL);
#endif
}
