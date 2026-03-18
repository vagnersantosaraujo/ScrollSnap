# ScrollSnap — Captura de Página Completa

![ScrollSnap Icon](icons/icon128.png)

Extensão para Google Chrome que captura páginas web inteiras — do cabeçalho ao rodapé — usando rolagem automática e costura nativa via Canvas API. Nenhum dado é enviado a servidores externos.

## ✨ Funcionalidades

- 📸 Captura da página completa com scroll automático
- 🎨 Interface Material Design 3
- 🔒 100% local — sem servidores externos
- ⚡ Suporte a páginas com lazy-load
- 📥 Download automático em PNG

## 🚀 Instalação (Modo Desenvolvedor)

1. Abra o Chrome e acesse `chrome://extensions`
2. Ative o **Modo do desenvolvedor** (toggle no canto superior direito)
3. Clique em **"Carregar sem compactação"**
4. Selecione a pasta `ScrollSnap`
5. O ícone da extensão aparecerá na barra do Chrome

## 🎯 Como Usar

1. Navegue até a página que deseja capturar
2. Clique no ícone do **ScrollSnap** na barra do Chrome
3. Clique em **"Capturar Página Completa"**
4. Aguarde a barra de progresso completar
5. O arquivo PNG será baixado automaticamente

## 📦 Empacotamento para a Chrome Web Store

```bash
# No painel de desenvolvedores do Chrome
# chrome://extensions → Empacotar extensão → Selecionar pasta ScrollSnap
```

Ou via linha de comando:
```bash
zip -r scrollsnap-v1.0.0.zip . -x "*.git*" -x "*.DS_Store"
```

## 🏗️ Arquitetura (Manifest V3)

```
ScrollSnap/
├── manifest.json     # Configuração MV3 (permissões: activeTab, scripting)
├── background.js     # Service Worker — orquestra captura
├── content.js        # Content Script — scroll + costura via Canvas
├── popup.html        # Interface MD3
├── popup.css         # Estilos MD3
├── popup.js          # Lógica do popup
└── icons/            # Ícones 16, 48, 128px
```

## 🔐 Permissões

| Permissão   | Motivo |
|-------------|--------|
| `activeTab` | Acesso temporário à aba ativa após clique do usuário |
| `scripting` | Injeção do content script para scroll e costura |

## 📝 Licença

MIT License © 2026 ScrollSnap
