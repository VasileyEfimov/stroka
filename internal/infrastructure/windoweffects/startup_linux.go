//go:build desktop && linux && cgo

package windoweffects

/*
#include <webkit2/webkit2.h>

#if WEBKIT_CHECK_VERSION(2, 30, 0)
// Разрешение звука относится только к первой навигации на встроенную
// страницу Wails. Все следующие переходы проверяет сам WebKit.
static gboolean startup_policy(WebKitWebView *view, WebKitPolicyDecision *decision,
                               WebKitPolicyDecisionType type, gpointer unused) {
    if (type != WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION) return FALSE;
    g_signal_handlers_disconnect_by_func(view, startup_policy, NULL);
    WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(
        WEBKIT_NAVIGATION_POLICY_DECISION(decision));
    WebKitURIRequest *request = webkit_navigation_action_get_request(action);
    if (g_strcmp0(webkit_uri_request_get_uri(request), "wails://wails/") != 0) return FALSE;
    WebKitWebsitePolicies *policies = webkit_website_policies_new_with_policies(
        "autoplay", WEBKIT_AUTOPLAY_ALLOW, NULL);
    webkit_policy_decision_use_with_policies(decision, policies);
    g_object_unref(policies);
    return TRUE;
}
#endif

// На X11 первое событие отрисовки может обогнать ответ оконного
// менеджера. Принимаем новый размер до отрисовки, иначе GTK успеет
// вывести обычное окно в левом верхнем углу развёрнутого.
static gboolean startup_configured(GtkWidget *widget, GdkEventConfigure *event, gpointer data) {
    if (event->width != gtk_widget_get_allocated_width(widget) ||
        event->height != gtk_widget_get_allocated_height(widget))
        g_source_remove(GPOINTER_TO_UINT(data));
    return FALSE;
}

static void release_startup_draw(gpointer data) {
    GtkWidget *widget = data;
    g_signal_handlers_disconnect_matched(widget, G_SIGNAL_MATCH_FUNC, 0, 0, NULL, startup_configured, NULL);
    GdkWindow *window = gtk_widget_get_window(widget);
    if (window) gdk_window_thaw_updates(window);
    g_object_unref(widget);
}

static gboolean startup_draw_timeout(gpointer data) {
    return G_SOURCE_REMOVE;
}

static void startup_mapped(GtkWidget *widget, gpointer unused) {
    g_signal_handlers_disconnect_by_func(widget, startup_mapped, NULL);
    GdkWindow *window = gtk_widget_get_window(widget);
    if (!(gdk_window_get_state(window) & (GDK_WINDOW_STATE_MAXIMIZED | GDK_WINDOW_STATE_FULLSCREEN))) return;
    gdk_window_freeze_updates(window);
    // Если размер совпал или менеджера окон нет, ответа может не быть.
    guint timer = g_timeout_add_full(G_PRIORITY_DEFAULT, 150, startup_draw_timeout,
                                     g_object_ref(widget), release_startup_draw);
    g_signal_connect(widget, "configure-event", G_CALLBACK(startup_configured), GUINT_TO_POINTER(timer));
}

// Wails 2.16 вызывает gtk_widget_show_all даже с StartHidden. Hide,
// Center и Maximise он ставит в очередь. Не даём GTK показать окно
// с исходными размерами до обработки этой очереди. Реализация окна
// без показа нужна для определения монитора и полноэкранного режима.
static gboolean prepare_window(gpointer data) {
    GtkWidget *window = data;
    gtk_widget_set_no_show_all(window, FALSE);
    gtk_widget_show_all(gtk_bin_get_child(GTK_BIN(window)));
    gtk_widget_realize(window);
    return G_SOURCE_REMOVE;
}

static gboolean defer_first_show(GSignalInvocationHint *hint, guint n, const GValue *params, gpointer unused) {
    GtkWidget *view = g_value_get_object(params);
    if (!WEBKIT_IS_WEB_VIEW(view)) return TRUE;
    GtkWidget *window = gtk_widget_get_toplevel(view);
    if (!GTK_IS_WINDOW(window)) return TRUE;
#if WEBKIT_CHECK_VERSION(2, 30, 0)
    g_signal_connect(view, "decide-policy", G_CALLBACK(startup_policy), NULL);
#endif
    gtk_widget_set_no_show_all(window, TRUE);
    g_signal_connect(window, "map", G_CALLBACK(startup_mapped), NULL);
    g_idle_add_full(G_PRIORITY_HIGH, prepare_window, g_object_ref(window), g_object_unref);
    // Снимаем перехват сразу, последующие окна и диалоги ведёт GTK.
    return FALSE;
}

static void stroka_prepare_startup_window(void) {
    gpointer widget_class = g_type_class_ref(GTK_TYPE_WIDGET);
    guint signal = g_signal_lookup("hierarchy-changed", GTK_TYPE_WIDGET);
    g_signal_add_emission_hook(signal, 0, defer_first_show, NULL, NULL);
    g_type_class_unref(widget_class);
}

// WebKit начинает рисовать после первого показа окна. Пока очередь GTK
// ждёт пиксели страницы, рисуем под ней первый (чёрный) кадр заставки.
// Размеры, фон и тень соответствуют #startup-splash в frontend/index.html.
static gboolean first_frame(GtkWidget *box, cairo_t *cr, gpointer data) {
    double w = gtk_widget_get_allocated_width(box);
    double h = gtk_widget_get_allocated_height(box);
    double width = MIN(960., MIN(w * .92, h * 1.52));
    double height = width * 9. / 16.;
    cairo_set_source_rgb(cr, 16./255, 18./255, 21./255);
    cairo_paint(cr);
    // Тень из полупрозрачных слоёв без размытия всей поверхности окна.
    for (int i = 16; i >= 0; i--) {
        double r = 14 + i*5;
        double x = (w-width)/2 + 14, y = (h-height)/2 + 14 + i*1.5;
        cairo_new_sub_path(cr);
        cairo_arc(cr, w-x, y, r, -G_PI_2, 0);
        cairo_arc(cr, w-x, h-y+3*i, r, 0, G_PI_2);
        cairo_arc(cr, x, h-y+3*i, r, G_PI_2, G_PI);
        cairo_arc(cr, x, y, r, G_PI, 3*G_PI_2);
        cairo_set_source_rgba(cr, 0, 0, 0, i == 0 ? 1 : (17-i)*.009);
        cairo_fill(cr);
    }
    return FALSE;
}

static gboolean remove_frame(gpointer box) {
    g_signal_handlers_disconnect_matched(box, G_SIGNAL_MATCH_FUNC, 0, 0, NULL, first_frame, NULL);
    gtk_widget_queue_draw(box);
    return G_SOURCE_REMOVE;
}

static void prepare_frame(GtkWidget *widget, gpointer unused) {
    if (WEBKIT_IS_WEB_VIEW(widget)) {
        g_signal_connect(widget, "draw", G_CALLBACK(first_frame), NULL);
        // Страница закрывает подложку сразу своим первым кадром. Убираем
        // обработчик и при отсутствии ответа WebKit, не задерживая окно.
        g_timeout_add_full(G_PRIORITY_DEFAULT, 2000, remove_frame, g_object_ref(widget), g_object_unref);
    } else if (GTK_IS_CONTAINER(widget)) {
        gtk_container_foreach(GTK_CONTAINER(widget), prepare_frame, NULL);
    }
}

static gboolean install_frame(gpointer unused) {
    GList *windows = gtk_window_list_toplevels();
    for (GList *w = windows; w; w = w->next)
        prepare_frame(GTK_WIDGET(w->data), NULL);
    g_list_free(windows);
    return G_SOURCE_REMOVE;
}

static void stroka_startup_frame(void) {
    g_idle_add_full(G_PRIORITY_HIGH, install_frame, NULL, NULL);
}
*/
import "C"

func PrepareStartupWindow() {
	C.stroka_prepare_startup_window()
}

func StartupFrame() {
	C.stroka_startup_frame()
}
