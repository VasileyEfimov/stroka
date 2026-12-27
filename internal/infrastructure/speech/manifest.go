// Package speech распознаёт русскую речь на машине пользователя.
package speech

// Из официального архива PyPI берём только нативную библиотеку Vosk
// с её зависимостями. Python не запускается. Оригинальные SHA-256 архива
// и файлов проверяются отдельно при установке и перед загрузкой.
type bundle struct {
	url, digest, prefix string
	files               map[string]string
}

const version = "vosk-ru-0.22-1"

var russian = bundle{
	url:    "https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip",
	digest: "961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4",
	prefix: "vosk-model-small-ru-0.22/",
	files: map[string]string{
		"graph/phones/word_boundary.int": "23081404fe1cc7338c013a4beec133637147d60472c06ab64ff88ee3d028a7b5",
		"graph/Gr.fst":                   "189b4f67c69eb34b9d8b47b12f184665e5445667ca5264579b61c6b9eb2cef1e",
		"graph/HCLr.fst":                 "0b096f4676f306aa3e60d2244ef1e24c5c699b8794acf3c3946b59bcc9dca831",
		"graph/disambig_tid.int":         "c3af3dbc5eb301c4b282480d785c04b1642a8db83210a12332e9790e50146fd2",
		"am/final.mdl":                   "36d67b53dc90d96ea48097f9e17e7c5937689ad76cb8bed25091317bbaf25919",
		"README":                         "b662517cacda14945e159538d6dd8faff23bd706e024c4fb338b6013c9939b9e",
		"conf/model.conf":                "dd7178da0e99fdbe489816c1e9702c3daa28e02accacc2993e0becb7af33b80c",
		"conf/mfcc.conf":                 "1e2228006d01d805ad1c267fee9f79709ca87ac51bd82b0e3f5c69ba543f0fc4",
		"ivector/final.dubm":             "7dffe22bd992d7274fba925632bded4756d82dfd9b962d3c703110251fdf35b8",
		"ivector/global_cmvn.stats":      "c600cbf4acfbfac99d587040d48dc31129cd635b112ff15bfa2e9d3b0cece1f8",
		"ivector/final.ie":               "94f2558d00fe199ac01409281352eb16707ec075baaf9cc0d7b53011583cfa0e",
		"ivector/final.mat":              "956577d396b636fe359b4321f10df5ed6a76bdfdec366b4a2b7d3242e524f04f",
		"ivector/splice.conf":            "9f0c5f7c82d18eaf25d8bce470efa9f7741f88411fe428774bc0a9bb69a24756",
		"ivector/online_cmvn.conf":       "a2f3571754b64297cb7efb2e7ca3df61995c5a45fcbb97188f90613552bb2dfe",
	},
}

var libraries = map[string]bundle{
	"linux-amd64": {
		url:    "https://files.pythonhosted.org/packages/fc/ca/83398cfcd557360a3d7b2d732aee1c5f6999f68618d1645f38d53e14c9ff/vosk-0.3.45-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.whl",
		digest: "25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f",
		prefix: "vosk/",
		files: map[string]string{
			"libvosk.so": "85c4654de3acdeb99abab86eeb2a6e603927d37089597c0fcc33d8638dc2ccaf",
		},
	},
	"linux-arm64": {
		url:    "https://files.pythonhosted.org/packages/a4/23/3130a69fa0bf4f5566a52e415c18cd854bf561547bb6505666a6eb1bb625/vosk-0.3.45-py3-none-manylinux2014_aarch64.whl",
		digest: "54efb47dd890e544e9e20f0316413acec7f8680d04ec095c6140ab4e70262704",
		prefix: "vosk/",
		files: map[string]string{
			"libvosk.so": "0e9df29f060a93cf3df3263a4d3635e1b75688a5fd84e86ade1599372e3c9597",
		},
	},
	"windows-amd64": {
		url:    "https://files.pythonhosted.org/packages/c0/4c/deb0861f7da9696f8a255f1731bb73e9412cca29c4b3888a3fcb2a930a59/vosk-0.3.45-py3-none-win_amd64.whl",
		digest: "6994ddc68556c7e5730c3b6f6bad13320e3519b13ce3ed2aa25a86724e7c10ac",
		prefix: "vosk/",
		files: map[string]string{
			"libgcc_s_seh-1.dll":  "201bf8a54ebb490f93ea4beb20740a483bf67036b90b5720f32d0c746a72d1e9",
			"libstdc++-6.dll":     "a1d96a848a567d7657e152cfe92e2fd62da412968cc11ec8bdb04bf20ebc5747",
			"libvosk.dll":         "9331c2f6a32cf77141af27c9750e79532718f51bbc2e3cea3c60f14ca4251e4e",
			"libwinpthread-1.dll": "92caeb8a4ea281c674003462a233f3b445b685b0a6f93eb11254feda2dda9cde",
		},
	},
	"darwin-amd64": macOS,
	"darwin-arm64": macOS,
}

var macOS = bundle{
	url:    "https://files.pythonhosted.org/packages/44/19/5e8299237bc2005c3d155d3b48adba6fd6484465ad5c970302fc1d37947d/vosk-0.3.44-py3-none-macosx_10_6_universal2.whl",
	digest: "029d0b3d6a5cff874c575b8a5814a4cccfb37608cff52e846c02a8c67a882801",
	prefix: "vosk/",
	files: map[string]string{
		"libvosk.dyld": "82fdfba0dde392a7dbba70f9c1a17f6e3da27a50444a9f53939508525a1e6fdf",
	},
}
