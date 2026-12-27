//go:build desktop && linux && cgo

package fileopen

/*
#cgo pkg-config: gio-2.0
#include <gio/gio.h>
#include <stdlib.h>

// Запрашиваем конкретное приложение для типа. Общая команда открытия URI
// может вывести диалог выбора или попытаться выполнить файл.
static gchar *open_document(const char *path) {
    GFile *file = g_file_new_for_path(path);
    gchar *type = g_content_type_guess(path, NULL, 0, NULL);
    if (!type || g_content_type_is_unknown(type)) {
        GFileInfo *info = g_file_query_info(file, G_FILE_ATTRIBUTE_STANDARD_CONTENT_TYPE,
            G_FILE_QUERY_INFO_NOFOLLOW_SYMLINKS, NULL, NULL);
        g_free(type);
        type = info ? g_strdup(g_file_info_get_content_type(info)) : NULL;
        if (info) g_object_unref(info);
    }
    GError *error = NULL;
    // Для двоичных данных без известной сигнатуры тоже может быть
    // зарегистрирован просмотрщик (например, шестнадцатеричный редактор).
    if (type &&
        !g_content_type_is_a(type, "application/x-executable") &&
        !g_content_type_is_a(type, "application/x-desktop") &&
        !g_content_type_is_a(type, "application/x-sharedlib")) {
        GAppInfo *app = g_app_info_get_default_for_type(type, FALSE);
        if (app) {
            GList files = {file, NULL, NULL};
            g_app_info_launch(app, &files, NULL, &error);
            g_object_unref(app);
        }
    }
    g_free(type);
    g_object_unref(file);
    if (!error) return NULL;
    if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_NOT_FOUND)) {
        g_error_free(error);
        return NULL;
    }
    gchar *message = g_strdup(error->message);
    g_error_free(error);
    return message;
}
*/
import "C"

import (
	"errors"
	"unsafe"
)

func openAssociated(path string) error {
	p := C.CString(path)
	defer C.free(unsafe.Pointer(p))
	if msg := C.open_document(p); msg != nil {
		defer C.g_free(C.gpointer(msg))
		return errors.New(C.GoString(msg))
	}
	return nil
}
