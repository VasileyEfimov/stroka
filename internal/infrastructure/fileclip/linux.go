//go:build desktop && linux && cgo

package fileclip

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>

// Файловые менеджеры запрашивают содержимое по требованию. Пока мы
// владеем буфером, URI хранится на стороне GTK, без указателей на память Go.
static void provide(GtkClipboard *cb,GtkSelectionData *out,guint type,gpointer uri) {
    if(type==0) {
        gchar *uris[]={uri,NULL};
        gtk_selection_data_set_uris(out,uris);
    } else {
        gchar *data=type==1?g_strconcat("copy\n",uri,NULL):g_strdup("0");
        gtk_selection_data_set(out,gtk_selection_data_get_target(out),8,(const guchar*)data,strlen(data));
        g_free(data);
    }
}
static void release_uri(GtkClipboard *cb,gpointer data) { g_free(data); }

typedef struct {
    gchar *uri;
    GAsyncQueue *result;
} CopyRequest;

static gboolean publish(gpointer opaque) {
    CopyRequest *request=opaque;
    GtkTargetEntry types[]={{"text/uri-list",0,0},{"x-special/gnome-copied-files",0,1},{"application/x-kde-cutselection",0,2}};
    GtkClipboard *cb=gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    gboolean ok=gtk_clipboard_set_with_data(cb,types,G_N_ELEMENTS(types),provide,release_uri,request->uri);
    if(ok) gtk_clipboard_set_can_store(cb,types,G_N_ELEMENTS(types));
    else g_free(request->uri);
    g_async_queue_push(request->result,GINT_TO_POINTER(ok?1:2));
    return G_SOURCE_REMOVE;
}

static int file_copy(const char *path) {
    gchar *uri=g_filename_to_uri(path,NULL,NULL);
    if(!uri) return 0;
    CopyRequest request={uri,g_async_queue_new()};
    g_main_context_invoke(NULL,publish,&request);
    int ok=GPOINTER_TO_INT(g_async_queue_pop(request.result))==1;
    g_async_queue_unref(request.result);
    return ok;
}
// Читаем только явно запрошенные файлы. GTK вызывается в потоке окна.
// Для старых версий Nautilus разбираем также специальный список GNOME.
static gboolean read_files(gpointer data) {
    GAsyncQueue *result=data;
    GtkClipboard *cb=gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    gchar **uris=gtk_clipboard_wait_for_uris(cb);
    if (!uris) {
        GdkAtom type=gdk_atom_intern_static_string("x-special/gnome-copied-files");
        GtkSelectionData *selection=gtk_clipboard_wait_for_contents(cb,type);
        if (selection) {
            gint len=gtk_selection_data_get_length(selection);
            if (len>0 && len<1024*1024) {
                gchar *raw=g_strndup((const gchar*)gtk_selection_data_get_data(selection),len);
                uris=g_uri_list_extract_uris(raw);
                g_free(raw);
            }
            gtk_selection_data_free(selection);
        }
    }
    GPtrArray *paths=g_ptr_array_new();
    for (guint i=0;uris && uris[i] && i<256;i++) {
        gchar *host=NULL;
        gchar *path=g_filename_from_uri(uris[i],&host,NULL);
        if (path && (!host || !*host || !g_ascii_strcasecmp(host,"localhost"))) g_ptr_array_add(paths,path);
        else g_free(path);
        g_free(host);
    }
    g_strfreev(uris);
    g_ptr_array_add(paths,NULL);
    g_async_queue_push(result,g_ptr_array_free(paths,FALSE));
    return G_SOURCE_REMOVE;
}

// Запрашиваем закодированные байты вместо распаковки снимка в GUI.
static gboolean read_image(gpointer data) {
    GtkClipboard *cb=gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    const char *types[]={"image/png","image/jpeg","image/gif"};
    GBytes *bytes=NULL;
    for (guint i=0;!bytes && i<G_N_ELEMENTS(types);i++) {
        GdkAtom type=gdk_atom_intern_static_string(types[i]);
        if (!gtk_clipboard_wait_is_target_available(cb,type)) continue;
        GtkSelectionData *selection=gtk_clipboard_wait_for_contents(cb,type);
        if (!selection) continue;
        gint len=gtk_selection_data_get_length(selection);
        if (len>0) bytes=g_bytes_new(gtk_selection_data_get_data(selection),MIN(len,(32<<20)+1));
        gtk_selection_data_free(selection);
    }
    g_async_queue_push(data,bytes?bytes:g_bytes_new(NULL,0));
    return G_SOURCE_REMOVE;
}

static GBytes *clipboard_image(void) {
    GAsyncQueue *result=g_async_queue_new();
    g_main_context_invoke(NULL,read_image,result);
    GBytes *image=g_async_queue_pop(result);
    g_async_queue_unref(result);
    return image;
}

static gchar **clipboard_files(void) {
    GAsyncQueue *result=g_async_queue_new();
    g_main_context_invoke(NULL,read_files,result);
    gchar **files=g_async_queue_pop(result);
    g_async_queue_unref(result);
    return files;
}
*/
import "C"

import (
	"errors"
	"unsafe"
)

func Copy(path string) error {
	p := C.CString(path)
	defer C.free(unsafe.Pointer(p))
	if C.file_copy(p) == 0 {
		return errors.New("не удалось передать файл в буфер обмена GTK")
	}
	return nil
}

func Paths() []string {
	files := C.clipboard_files()
	defer C.g_strfreev(files)
	paths := make([]string, 0)
	for _, file := range unsafe.Slice(files, int(C.g_strv_length(files))) {
		paths = append(paths, C.GoString((*C.char)(unsafe.Pointer(file))))
	}
	return paths
}

func Image() []byte {
	b := C.clipboard_image()
	defer C.g_bytes_unref(b)
	return C.GoBytes(unsafe.Pointer(C.g_bytes_get_data(b, nil)), C.int(C.g_bytes_get_size(b)))
}
