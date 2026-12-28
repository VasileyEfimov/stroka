//go:build desktop && linux && cgo

package windoweffects

/*
#include <webkit2/webkit2.h>

// WebKit начинает рисовать после первого показа окна. Пока очередь GTK
// ждёт пиксели страницы, рисуем под ней первый (чёрный) кадр заставки.
// Размеры, фон и тень соответствуют #startup-splash в frontend/index.html.
static gboolean first_frame(GtkWidget *box, cairo_t *cr, gpointer data) {
    double w = gtk_widget_get_allocated_width(box);
    double h = gtk_widget_get_allocated_height(box);
    double width = MIN(960., MIN(w * .92, h * 1.52));
    double height = width * 9. / 16.;
    cairo_set_source_rgb(cr, 80./255, 81./255, 85./255);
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

func StartupFrame() {
	C.stroka_startup_frame()
}
