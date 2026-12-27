//go:build desktop && linux && cgo

#include <gtk/gtk.h>
#include <pango/pangofc-fontmap.h>
#include <string.h>
#ifdef GDK_WINDOWING_X11
#include <gdk/gdkx.h>
#endif

// Вызов приходит из горутины Wails. Системный звонок выполняем в
// потоке GTK без создания собственного аудиопотока в WebKit.
static gboolean agent_bell(gpointer data) {
    GdkDisplay *display = gdk_display_get_default();
    if (display) gdk_display_beep(display);
    return G_SOURCE_REMOVE;
}

void stroka_agent_bell(void) {
    g_idle_add(agent_bell, NULL);
}

// В Wails строка меню и контейнер WebView расположены рядом в вертикальном GtkBox.
static GtkWidget *menu_bar(GtkWindow *window) {
    GtkWidget *box = gtk_bin_get_child(GTK_BIN(window));
    if (!GTK_IS_BOX(box)) return NULL;
    GList *children = gtk_container_get_children(GTK_CONTAINER(box));
    GtkWidget *bar = NULL;
    for (GList *it = children; it; it = it->next) {
        bar = g_object_get_data(G_OBJECT(it->data), "stroka-menu-bar");
        if (bar) break;
        if (GTK_IS_MENU_BAR(it->data)) {
            bar = GTK_WIDGET(it->data);
            break;
        }
    }
    g_list_free(children);
    return bar;
}

// В Wails 2.16 для Linux замена меню создаёт новый GtkMenuBar, а в GtkBox
// остаётся прежний. Меняем чувствительность его пунктов в главном потоке GTK.
static gboolean update_git_menu(gpointer data) {
    gboolean enabled = GPOINTER_TO_INT(data);
    GList *windows = gtk_window_list_toplevels();
    for (GList *w = windows; w; w = w->next) {
        GtkWidget *bar = menu_bar(GTK_WINDOW(w->data));
        if (!bar) continue;
        GList *groups = gtk_container_get_children(GTK_CONTAINER(bar));
        for (GList *g = groups; g; g = g->next) {
            if (!GTK_IS_MENU_ITEM(g->data)) continue;
            GtkMenuItem *group = GTK_MENU_ITEM(g->data);
            if (g_strcmp0(gtk_menu_item_get_label(group), "Git") != 0) continue;
            GtkWidget *popup = gtk_menu_item_get_submenu(group);
            if (!GTK_IS_MENU(popup)) continue;
            GList *items = gtk_container_get_children(GTK_CONTAINER(popup));
            for (GList *it = items; it; it = it->next) {
                if (!GTK_IS_MENU_ITEM(it->data)) continue;
                const char *label = gtk_menu_item_get_label(GTK_MENU_ITEM(it->data));
                gtk_widget_set_sensitive(GTK_WIDGET(it->data), enabled || g_strcmp0(label, "Clone…") == 0);
            }
            g_list_free(items);
        }
        g_list_free(groups);
    }
    g_list_free(windows);
    return G_SOURCE_REMOVE;
}

void stroka_set_git_menu(int enabled) {
    g_idle_add_full(G_PRIORITY_DEFAULT, update_git_menu, GINT_TO_POINTER(enabled), NULL);
}

// В Wails 2.16 обработчик activate получает сам пункт как user_data.
// На время программной смены флажка блокируем этот обработчик, иначе
// GTK повторно отправит команду приложению и переключит настройку обратно.
static void check_items(GtkWidget *parent, const gchar *const *labels) {
    GList *items = gtk_container_get_children(GTK_CONTAINER(parent));
    for (GList *it = items; it; it = it->next) {
        GtkWidget *item = it->data;
        if (!GTK_IS_MENU_ITEM(item)) continue;
        GtkWidget *popup = gtk_menu_item_get_submenu(GTK_MENU_ITEM(item));
        if (GTK_IS_MENU(popup)) check_items(popup, labels);
        if (!GTK_IS_CHECK_MENU_ITEM(item)) continue;
        const char *label = gtk_menu_item_get_label(GTK_MENU_ITEM(item));
        gboolean checked = label && g_strv_contains(labels, label);
        if (gtk_check_menu_item_get_active(GTK_CHECK_MENU_ITEM(item)) == checked) continue;
        guint signal = g_signal_lookup("activate", GTK_TYPE_MENU_ITEM);
        GSignalMatchType match = G_SIGNAL_MATCH_ID | G_SIGNAL_MATCH_DATA;
        g_signal_handlers_block_matched(item, match, signal, 0, NULL, NULL, item);
        gtk_check_menu_item_set_active(GTK_CHECK_MENU_ITEM(item), checked);
        g_signal_handlers_unblock_matched(item, match, signal, 0, NULL, NULL, item);
    }
    g_list_free(items);
}

static gboolean update_menu_checks(gpointer data) {
    GList *windows = gtk_window_list_toplevels();
    for (GList *w = windows; w; w = w->next) {
        GtkWidget *bar = menu_bar(GTK_WINDOW(w->data));
        if (bar) check_items(bar, data);
    }
    g_list_free(windows);
    return G_SOURCE_REMOVE;
}

void stroka_set_menu_checks(const char *labels) {
    // У потока GTK своя копия. Строка из Go живёт только до возврата.
    g_idle_add_full(G_PRIORITY_DEFAULT, update_menu_checks, g_strsplit(labels, "\n", -1),
                    (GDestroyNotify)g_strfreev);
}

// Вложенные меню GTK живут в отдельных окнах. Регистрируем общий стиль
// только на подписях меню Wails, сохраняя оформление остальных виджетов.
static void attach_menu_font(GtkWidget *parent, GtkCssProvider *style) {
    GList *items = gtk_container_get_children(GTK_CONTAINER(parent));
    for (GList *it = items; it; it = it->next) {
        GtkWidget *item = it->data;
        if (!GTK_IS_MENU_ITEM(item)) continue;
        GtkWidget *label = gtk_bin_get_child(GTK_BIN(item));
        if (GTK_IS_LABEL(label))
            gtk_style_context_add_provider(gtk_widget_get_style_context(label),
                GTK_STYLE_PROVIDER(style), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
        GtkWidget *popup = gtk_menu_item_get_submenu(GTK_MENU_ITEM(item));
        if (GTK_IS_MENU(popup)) attach_menu_font(popup, style);
    }
    g_list_free(items);
}

static gboolean update_menu_font(gpointer data) {
    int fd = GPOINTER_TO_INT(data);
    GList *windows = gtk_window_list_toplevels();
    for (GList *it = windows; it; it = it->next) {
        GtkWidget *bar = menu_bar(GTK_WINDOW(it->data));
        if (!bar) continue;
        GtkCssProvider *style = g_object_get_data(G_OBJECT(bar), "stroka-menu-font");
        if (!style) {
            if (fd < 0) continue;
            char path[64];
            g_snprintf(path, sizeof path, "/proc/self/fd/%d", fd);
            if (!FcConfigAppFontAddFile(FcConfigGetCurrent(), (const FcChar8 *)path)) continue;
            PangoFontMap *map = pango_context_get_font_map(gtk_widget_get_pango_context(bar));
            if (PANGO_IS_FC_FONT_MAP(map))
                pango_fc_font_map_config_changed(PANGO_FC_FONT_MAP(map));
            style = gtk_css_provider_new();
            attach_menu_font(bar, style);
            g_object_set_data_full(G_OBJECT(bar), "stroka-menu-font", style, g_object_unref);
        }
        // Пустой стиль возвращает текущее оформление темы, включая размер.
        gtk_css_provider_load_from_data(style, fd < 0 ? "" :
            "label { font-family: OpenMono; font-weight: normal; font-style: normal; }", -1, NULL);
    }
    g_list_free(windows);
    return G_SOURCE_REMOVE;
}

void stroka_set_menu_font(int fd) {
    g_idle_add_full(G_PRIORITY_DEFAULT, update_menu_font, GINT_TO_POINTER(fd), NULL);
}

#ifdef GDK_WINDOWING_X11
#define BLUR gdk_atom_intern_static_string("_KDE_NET_WM_BLUR_BEHIND_REGION")
#define CONTRAST gdk_atom_intern_static_string("_KDE_NET_WM_BACKGROUND_CONTRAST_REGION")

// KWin объявляет эффекты свойствами корневого окна. Записываем только в окно Stroka.
static gboolean advertised(GdkWindow *window, GdkAtom effect) {
    GdkWindow *root = gdk_screen_get_root_window(gdk_window_get_screen(window));
    guchar *data = NULL;
    gboolean available = gdk_property_get(root, effect, GDK_NONE, 0, 4, FALSE, NULL, NULL, NULL, &data);
    g_free(data);
    return available;
}

// В X11 координаты задаются в физических пикселях. Обновляем их и после
// смены масштаба, шрифта или ширины окна, пока размытие ограничено меню.
static void blur_menu(GtkWidget *bar, GtkAllocation *size, gpointer unused) {
    if (!g_object_get_data(G_OBJECT(bar), "stroka-menu-only")) return;
    GtkWidget *row = gtk_widget_get_parent(bar);
    GtkAllocation full;
    if (g_object_get_data(G_OBJECT(row), "stroka-menu-bar")) {
        gtk_widget_get_allocation(row, &full);
        bar = row;
        size = &full;
    }
    GtkWidget *top = gtk_widget_get_toplevel(bar);
    GdkWindow *window = gtk_widget_get_window(top);
    int x, y;
    if (!window || !gtk_widget_translate_coordinates(bar, top, 0, 0, &x, &y)) return;
    int scale = gtk_widget_get_scale_factor(top);
    gulong rect[] = { x * scale, y * scale, size->width * scale, size->height * scale };
    gdk_property_change(window, BLUR, gdk_atom_intern_static_string("CARDINAL"),
                        32, GDK_PROP_MODE_REPLACE, (guchar *)rect, 4);
}

static void blur_window(GdkWindow *window, double strength) {
    // Пустая область охватывает всё окно при любом размере. Радиус фильтра
    // общий у KWin. Ослабляем детали размытого фона до 15% исходного контраста
    // с сохранением среднего серого. Матрица действует до отрисовки содержимого.
    gulong data[16] = {0};
    gdk_property_change(window, BLUR, gdk_atom_intern_static_string("CARDINAL"),
                        32, GDK_PROP_MODE_REPLACE, (guchar *)data, 0);
    float contrast = 1.0 - 0.85 * strength;
    float offset = (1 - contrast) / 2;
    float matrix[] = { contrast, 0, 0, 0, 0, contrast, 0, 0,
                       0, 0, contrast, 0, offset, offset, offset, 1 };
    // Для формата 32 Xlib читает массив long даже на 64-разрядных платформах.
    for (int i = 0; i < 16; ++i) {
        guint32 bits;
        memcpy(&bits, &matrix[i], sizeof bits);
        data[i] = bits;
    }
    gdk_property_change(window, CONTRAST, CONTRAST, 32, GDK_PROP_MODE_REPLACE, (guchar *)data, 16);
}
#endif

// Wails передаёт флаг из отдельной горутины. Виджеты трогаем
// только в потоке GTK при открытии каждого подменю.
static gint light_popups;
void stroka_set_light_popups(int light) {
    g_atomic_int_set(&light_popups, light);
}

// В GTK выпадающее меню живёт в собственном окне за пределами WebView.
// Оформляем только подменю Stroka, оставляя системные диалоги выбора файлов GTK.
static void popup_mapped(GtkWidget *menu, gpointer unused) {
    GtkWidget *top = gtk_widget_get_toplevel(menu);
    if (!GTK_IS_WINDOW(top) || !gdk_screen_is_composited(gtk_widget_get_screen(top))) return;
    gtk_widget_set_opacity(top, g_atomic_int_get(&light_popups) ? 0.82 : 0.93);
#ifdef GDK_WINDOWING_X11
    GdkWindow *window = gtk_widget_get_window(top);
    if (window && GDK_IS_X11_DISPLAY(gdk_window_get_display(window)) && advertised(window, BLUR))
        gdk_property_change(window, BLUR, gdk_atom_intern_static_string("CARDINAL"),
                            32, GDK_PROP_MODE_REPLACE, NULL, 0);
#endif
}

static void style_submenus(GtkWidget *parent, GtkCssProvider *provider) {
    GList *items = gtk_container_get_children(GTK_CONTAINER(parent));
    for (GList *it = items; it; it = it->next) {
        GtkWidget *item = it->data;
        if (!GTK_IS_MENU_ITEM(item)) continue;
        if (GTK_IS_MENU(parent))
            gtk_style_context_add_provider(gtk_widget_get_style_context(item),
                GTK_STYLE_PROVIDER(provider), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
        GtkWidget *popup = gtk_menu_item_get_submenu(GTK_MENU_ITEM(item));
        if (!GTK_IS_MENU(popup)) continue;
        gtk_style_context_add_provider(gtk_widget_get_style_context(popup),
            GTK_STYLE_PROVIDER(provider), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
        g_signal_connect(popup, "map", G_CALLBACK(popup_mapped), NULL);
        style_submenus(popup, provider);
    }
    g_list_free(items);
}

static void tint_menu(GtkWidget *bar, gboolean translucent) {
    if (!bar) return;
    GtkCssProvider *style = g_object_get_data(G_OBJECT(bar), "stroka-menu-style");
    if (style && GPOINTER_TO_INT(g_object_get_data(G_OBJECT(bar), "stroka-tinted")) == translucent)
        return;
    if (!style) {
        GtkCssProvider *popups = gtk_css_provider_new();
        gtk_css_provider_load_from_data(popups,
            "menu { background-image: none; background-color: @theme_bg_color; border: 0; border-radius: 9px; padding: 5px; }"
            "menuitem { padding: 5px 10px; border: 0; border-radius: 4px; }"
            "menuitem:hover { background-image: none; background-color: #25759b; color: white; }", -1, NULL);
        style_submenus(bar, popups);
        g_object_unref(popups);
        style = gtk_css_provider_new();
        gtk_style_context_add_provider(gtk_widget_get_style_context(bar),
            GTK_STYLE_PROVIDER(style), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
        g_object_set_data_full(G_OBJECT(bar), "stroka-menu-style", style, g_object_unref);
#ifdef GDK_WINDOWING_X11
        g_signal_connect(bar, "size-allocate", G_CALLBACK(blur_menu), NULL);
#endif
    }
    gtk_css_provider_load_from_data(style, translucent ?
        "menubar, .stroka-menu-row { background-image: none; background-color: alpha(@theme_bg_color, 0.84); }" :
        "menubar, .stroka-menu-row { background-image: none; background-color: @theme_bg_color; }", -1, NULL);
    g_object_set_data(G_OBJECT(bar), "stroka-tinted", GINT_TO_POINTER(translucent));
}

static const char *apply_blur(GtkWindow *top, double strength) {
    GtkWidget *bar = menu_bar(top);
    const char *unavailable = strength > 0 ? "Для размытия требуется KWin с включённым эффектом размытия в X11." : NULL;
#ifdef GDK_WINDOWING_X11
    GdkWindow *window = gtk_widget_get_window(GTK_WIDGET(top));
    if (window && GDK_IS_X11_DISPLAY(gdk_window_get_display(window))) {
        gboolean enabled = gdk_screen_is_composited(gtk_widget_get_screen(GTK_WIDGET(top))) && advertised(window, BLUR);
        tint_menu(bar, enabled);
        if (bar) g_object_set_data(G_OBJECT(bar), "stroka-menu-only", GINT_TO_POINTER(enabled && strength == 0));
        if (enabled && strength > 0) {
            blur_window(window, strength);
            if (!advertised(window, CONTRAST))
                return "Фон размыт. Для изменения матовости включите в KWin эффект контраста фона.";
            return NULL;
        }
        gdk_property_delete(window, CONTRAST);
        if (enabled && bar) {
            GtkAllocation size;
            gtk_widget_get_allocation(bar, &size);
            blur_menu(bar, &size, NULL);
        } else {
            gdk_property_delete(window, BLUR);
        }
        return enabled ? NULL : unavailable;
    }
#endif
    tint_menu(bar, FALSE);
    return unavailable;
}

typedef struct {
    gboolean blur;
    double value;
    GAsyncQueue *result;
} Request;

static gboolean apply_effect(gpointer data) {
    Request *request = data;
    const char *error = "Окно Stroka ещё не готово.";
    GList *windows = gtk_window_list_toplevels();
    for (GList *it = windows; it; it = it->next) {
        GtkWindow *window = GTK_WINDOW(it->data);
        const char *title = gtk_window_get_title(window);
        if (!title || !g_str_has_prefix(title, "Stroka")) continue;
        if (request->blur) {
            error = apply_blur(window, request->value);
        } else {
            gtk_widget_set_opacity(GTK_WIDGET(window), request->value);
            error = NULL;
        }
        break;
    }
    g_list_free(windows);
    g_async_queue_push(request->result, (gpointer)(error ? error : ""));
    g_async_queue_unref(request->result);
    g_free(request);
    return G_SOURCE_REMOVE;
}

// GTK работает только в главном потоке. Мост получает результат применения.
// При остановке цикла событий ожидание ограничено, очередь живёт до конца вызова.
static const char *set_effect(gboolean blur, double value) {
    GAsyncQueue *result = g_async_queue_new();
    Request *request = g_new(Request, 1);
    *request = (Request){blur, value, g_async_queue_ref(result)};
    if (g_main_context_is_owner(g_main_context_default()))
        apply_effect(request);
    else
        g_idle_add_full(G_PRIORITY_DEFAULT, apply_effect, request, NULL);
    const char *error = g_async_queue_timeout_pop(result, 2 * G_TIME_SPAN_SECOND);
    g_async_queue_unref(result);
    if (!error) return "Окно Stroka не ответило.";
    return *error ? error : NULL;
}

const char *stroka_set_opacity(double value) { return set_effect(FALSE, value); }
const char *stroka_set_blur(double strength) { return set_effect(TRUE, strength); }

// У GTK верхняя строка находится за пределами WebView. Сохраняем исходное
// меню Wails с его подменю, стилями и обработчиками. Кнопки делят с ним строку.
extern void stroka_open_sheet(int index);
extern void stroka_sheet_hint(int index, double center, unsigned int seq);

// События приходят в потоке GTK. Передаём координату относительно всей
// строки, чтобы при масштабировании WebView подсказка осталась под кнопкой.
static void sheet_hint(GtkWidget *button, int index) {
    static guint seq = 0;
    GtkWidget *row = gtk_widget_get_parent(button);
    int x, y;
    if (!row || !gtk_widget_translate_coordinates(button, row, 0, 0, &x, &y)) return;
    double width = gtk_widget_get_allocated_width(row);
    if (width > 0) stroka_sheet_hint(index, (x + gtk_widget_get_allocated_width(button) / 2.0) / width, ++seq);
}

static gboolean sheet_hover(GtkWidget *button, GdkEventCrossing *event, gpointer index) {
    if (event->detail != GDK_NOTIFY_INFERIOR)
        sheet_hint(button, event->type == GDK_ENTER_NOTIFY ? GPOINTER_TO_INT(index) : -1);
    return FALSE;
}

static gboolean sheet_focus(GtkWidget *button, GdkEventFocus *event, gpointer index) {
    sheet_hint(button, event->in ? GPOINTER_TO_INT(index) : -1);
    return FALSE;
}

static void open_sheet(GtkButton *button, gpointer index) {
    sheet_hint(GTK_WIDGET(button), -1);
    stroka_open_sheet(GPOINTER_TO_INT(index));
}

typedef struct {
    gboolean visible;
    char *svg[7];
    GAsyncQueue *result;
} SheetButtons;

static gboolean add_sheets(gpointer data) {
    SheetButtons *request = data;
    GList *windows = gtk_window_list_toplevels();
    GtkWidget *bar = NULL;
    for (GList *w = windows; w && !bar; w = w->next)
        bar = menu_bar(GTK_WINDOW(w->data));
    g_list_free(windows);
    if (!bar) goto done;
    GtkWidget *box = gtk_widget_get_parent(bar);
    if (g_object_get_data(G_OBJECT(box), "stroka-menu-bar")) {
        GList *children = gtk_container_get_children(GTK_CONTAINER(box));
        for (GList *it = children; it; it = it->next) {
            GtkWidget *button = GTK_WIDGET(it->data);
            if (!GTK_IS_BUTTON(button)) continue;
            gtk_widget_set_no_show_all(button, !request->visible);
            gtk_widget_set_visible(button, request->visible);
        }
        g_list_free(children);
        goto done;
    }
    // До первого включения оставляем штатную строку Wails без изменений.
    if (!request->visible) goto done;
    GtkWidget *row = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 0);
    g_object_set_data(G_OBJECT(row), "stroka-menu-bar", bar);
    g_object_ref(bar);
    gtk_container_remove(GTK_CONTAINER(box), bar);
    gtk_box_pack_start(GTK_BOX(row), bar, FALSE, FALSE, 0);
    // В GNOME прозрачный GtkBox показывал рабочий стол под значками.
    // Рисуем общий фон один раз на всю ширину, включая область за кнопками.
    if (!g_object_get_data(G_OBJECT(bar), "stroka-menu-style")) tint_menu(bar, FALSE);
    GtkCssProvider *tint = g_object_get_data(G_OBJECT(bar), "stroka-menu-style");
    gtk_style_context_add_class(gtk_widget_get_style_context(row), "stroka-menu-row");
    gtk_style_context_add_provider(gtk_widget_get_style_context(row),
        GTK_STYLE_PROVIDER(tint), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
#ifdef GDK_WINDOWING_X11
    g_signal_connect_swapped(row, "size-allocate", G_CALLBACK(blur_menu), bar);
#endif
    g_object_unref(bar);
    gtk_box_pack_start(GTK_BOX(box), row, FALSE, FALSE, 0);
    gtk_box_reorder_child(GTK_BOX(box), row, 0);
    const char *names[] = {"K8s", "Redis", "SSH", "Bash", "PostgreSQL", "ScyllaDB", "ClickHouse"};
    GtkCssProvider *style = gtk_css_provider_new();
    gtk_css_provider_load_from_data(style,
        "menubar { background-image: none; background-color: transparent; }"
        "button { padding: 2px 6px; min-width: 16px; min-height: 18px; border: 0; border-radius: 4px; }"
        "button:focus { outline: 1px solid #3888cb; outline-offset: -2px; }", -1, NULL);
    gtk_style_context_add_provider(gtk_widget_get_style_context(bar),
        GTK_STYLE_PROVIDER(style), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION + 1);
    for (guint i = 0; i < G_N_ELEMENTS(names); i++) {
        GInputStream *stream = g_memory_input_stream_new_from_data(request->svg[i], strlen(request->svg[i]), NULL);
        GdkPixbuf *pixbuf = gdk_pixbuf_new_from_stream_at_scale(stream, 19, 19, TRUE, NULL, NULL);
        g_object_unref(stream);
        GtkWidget *button = gtk_button_new();
        if (pixbuf) {
            gtk_button_set_image(GTK_BUTTON(button), gtk_image_new_from_pixbuf(pixbuf));
            gtk_button_set_always_show_image(GTK_BUTTON(button), TRUE);
            g_object_unref(pixbuf);
        } else gtk_button_set_label(GTK_BUTTON(button), names[i]);
        gtk_widget_add_events(button, GDK_ENTER_NOTIFY_MASK | GDK_LEAVE_NOTIFY_MASK);
        atk_object_set_name(gtk_widget_get_accessible(button), names[i]);
        gtk_button_set_relief(GTK_BUTTON(button), GTK_RELIEF_NONE);
        gtk_style_context_add_provider(gtk_widget_get_style_context(button), GTK_STYLE_PROVIDER(style), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
        gtk_widget_set_focus_on_click(button, FALSE);
        g_signal_connect(button, "enter-notify-event", G_CALLBACK(sheet_hover), GINT_TO_POINTER(i));
        g_signal_connect(button, "leave-notify-event", G_CALLBACK(sheet_hover), GINT_TO_POINTER(i));
        g_signal_connect(button, "focus-in-event", G_CALLBACK(sheet_focus), GINT_TO_POINTER(i));
        g_signal_connect(button, "focus-out-event", G_CALLBACK(sheet_focus), GINT_TO_POINTER(i));
        g_signal_connect(button, "clicked", G_CALLBACK(open_sheet), GINT_TO_POINTER(i));
        gtk_box_pack_start(GTK_BOX(row), button, FALSE, FALSE, 0);
    }
    g_object_unref(style);
    gtk_widget_show_all(row);
done:
    g_async_queue_push(request->result, GINT_TO_POINTER(bar ? 1 : 2));
    return G_SOURCE_REMOVE;
}

int stroka_install_sheets(int visible, char *k8s, char *redis, char *ssh, char *bash, char *postgres, char *scylla, char *clickhouse) {
    SheetButtons request = {visible, {k8s, redis, ssh, bash, postgres, scylla, clickhouse}, g_async_queue_new()};
    g_main_context_invoke(NULL, add_sheets, &request);
    int ok = GPOINTER_TO_INT(g_async_queue_pop(request.result)) == 1;
    g_async_queue_unref(request.result);
    return ok;
}
