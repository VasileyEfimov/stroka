package locale

import "golang.org/x/sys/windows"

func System() string {
	// Региональные настройки форматов могут отличаться от языка Windows.
	languages, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err != nil || len(languages) == 0 {
		return ""
	}
	return languages[0]
}
