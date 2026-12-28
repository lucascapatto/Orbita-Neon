# Checklist de Publicação — Órbita Neon na Google Play Store (PWA / TWA `.aab`)

Este guia reúne o passo a passo completo para empacotar o **Órbita Neon** em um **Android App Bundle (`.aab`)** via **Trusted Web Activity (TWA)** usando **Bubblewrap** e publicá-lo na Google Play Store sem barra de endereço do navegador.

---

## 1. Hospedagem HTTPS e PWA

- [x] Publicar a build web (`index.html`, `manifest.json`, `service-worker.js`, `styles/`, `vendor/`, `src/`, `assets/`) em um domínio **HTTPS** válido: publicado no Google Cloud Run em `https://orbita-neon.cloud.run`.
- [ ] Confirmar no Chrome DevTools → **Application → Manifest** que não há erros e os ícones `192×192`, `512×512` e `maskable 512×512` carregam corretamente.
- [ ] Confirmar em **Application → Service Workers** que `service-worker.js` está `activated and is running` e funciona offline após o primeiro carregamento.
- [ ] Validar pontuação de PWA / performance em celular real (verificar `#perfMeter` ligando o botão `INFO`).

---

## 2. Configuração do Bubblewrap / TWA

- [ ] Instalar Node.js 18+ e `@bubblewrap/cli`:
  ```bash
  npm install -g @bubblewrap/cli
  ```
- [x] Substituir `SEU-DOMINIO-HTTPS-AQUI.example.com` em `android-playstore/twa-manifest.json` pelo domínio HTTPS real (`orbita-neon.cloud.run`).
- [ ] Gerar ou reutilizar uma **keystore de produção** (guarde em local seguro com backup — nunca commite `.keystore` no Git):
  ```bash
  keytool -genkeypair -v -keystore android.keystore -alias orbita-neon \
    -keyalg RSA -keysize 2048 -validity 10000
  ```
- [ ] Extrair a impressão digital **SHA-256** da chave de assinatura:
  ```bash
  keytool -list -v -keystore android.keystore -alias orbita-neon
  ```
- [ ] Colar o SHA-256 em `android-playstore/assetlinks.json` (substituindo o valor de exemplo) e publicar o arquivo em:
  `https://orbita-neon.cloud.run/.well-known/assetlinks.json`
  *(O `server.js` já está preparado para servir `.well-known/assetlinks.json` na raiz do repositório com `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-cache` e HTTP 200 assim que o arquivo for adicionado e republicado.)*

---

## 3. Geração do Android App Bundle (`.aab`)

- [ ] Dentro da pasta `android-playstore/`, inicializar/atualizar o projeto Android com Bubblewrap:
  ```bash
  bubblewrap update
  ```
- [ ] Conferir no `app/build.gradle` gerado:
  - `applicationId`: `com.lucascapatto.orbitaneon`
  - `minSdkVersion`: `24` (Android 7.0+)
  - `targetSdkVersion`: `34` ou superior (exigência atual da Google Play)
  - `versionCode`: inteiro incremental (`1`, `2`, `3`…)
  - `versionName`: string semântica (`1.0.0`, `1.0.1`…)
- [ ] Gerar o bundle assinado:
  ```bash
  bubblewrap build
  ```
  Saída esperada: `app-release-bundle.aab`.

---

## 4. Digital Asset Links com Play App Signing (IMPORTANTE)

- [ ] Ao ativar o **Play App Signing** no Google Play Console, a Google re-assina o app com uma chave própria.
- [ ] Copie o **SHA-256 do certificado de assinatura do app** (em *Configuração → Integridade do app → Assinatura de apps*) e adicione-o ao array `sha256_cert_fingerprints` em `/.well-known/assetlinks.json` (mantendo também a chave de upload, se desejar testar APKs locais).
- [ ] Sem esse passo, o app abre com a barra de URL do Chrome no topo!

---

## 5. Submissão no Google Play Console

- [ ] Criar conta de desenvolvedor Google Play e novo app (`Órbita Neon`, idioma padrão **pt-BR**, tipo **Jogo**).
- [ ] Preencher ficha da loja:
  - Ícone `512×512` (pode usar `assets/icons/icon-512.png`).
  - Gráfico de recursos `1024×500`.
  - Capturas de tela mobile (vertical e horizontal, sem o botão `INFO` ativo).
  - Descrição curta e completa destacando o combate orbital neon 3D.
- [ ] Publicar uma **Política de Privacidade** em URL pública HTTPS (mesmo para jogos 100% offline).
- [ ] Preencher **Segurança dos dados (Data Safety)** e **Classificação de conteúdo (IARC)**.
- [ ] Enviar `app-release-bundle.aab` primeiro na faixa **Teste interno** ou **Teste fechado** (requisito da Google para novas contas pessoais: período mínimo de testadores opt-in antes da produção).
- [ ] Testar em dispositivos reais:
  - Tela cheia sem barra de endereço.
  - Respeito a `safe-area-inset` (notch e barra de gestos Android).
  - Desbloqueio de áudio no primeiro toque, panning estéreo e ausência de clipping.
  - Feedback háptico nos botões de tiro, míssil, bomba, nitro e dano.
  - Modo avião / offline (carregamento via `service-worker.js`).
  - Suspensão/retomada de áudio e pausa automática ao minimizar o app.
- [ ] Promover para **Produção** após aprovação dos testes.
