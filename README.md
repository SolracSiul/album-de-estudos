# Álbum de estudos

Site estático (HTML, CSS e JavaScript puros, sem dependências) para estudar os tópicos que você ainda não domina.

- Adicione um tópico: ele vira uma figurinha.
- Clique na figurinha para escrever a sua explicação. Ao salvar, ela ganha cor.
- Crie grupos com título e arraste as figurinhas para dentro (no celular, segure e arraste).

- **Stories:** os círculos no topo passam as figurinhas explicadas em tela cheia. "Hoje" traz até 10 por dia, começando pelas que você não vê há mais tempo.
- **Modo Anki:** repetição espaçada com as regras clássicas do Anki (SM-2): passos de 1 e 10 minutos, quatro notas, limite diário, desfazer, adiar, suspender, lacunas `{{assim}}`, treino livre e estatísticas. Grupos são os baralhos. O progresso sincroniza separado do texto.
- **Exportar e importar JSON:** o arquivo traz grupos, figurinhas e explicações. Ao importar, as figurinhas são atualizadas pelo `id`; o que não estiver no arquivo continua no álbum, e o que você editou depois de exportar não é sobrescrito.

## Onde ficam as anotações

No navegador, cifradas com a senha de 4 dígitos (PBKDF2 + AES-GCM). A senha não é guardada e não pode ser recuperada. Quatro dígitos barram quem pega o seu aparelho para olhar, mas não alguém técnico que copie os dados do navegador e teste as 10 mil combinações.

Se o álbum estiver conectado a um servidor, uma cópia cifrada também vai para lá. Essa cópia usa um código aleatório de 256 bits, não a senha de 4 dígitos. O servidor guarda só um resumo para conferir o acesso: ele não tem como ler as anotações. Nada disso vai para este repositório.

## Servidor

`servidor/servidor.py` usa só a biblioteca padrão do Python e guarda um arquivo. Fica atrás do nginx, com HTTPS e limite de requisições, ou atrás de um Caddy em Docker que já exista na máquina. Memória máxima: 64 MB. Para instalar ou atualizar em uma VPS Ubuntu da Hostinger:

```
curl -fsSL https://raw.githubusercontent.com/SolracSiul/album-de-estudos/main/servidor/instalar.sh | sudo bash -s -- NOME.hstgr.cloud
```

Se um Caddy em Docker já usar as portas 80 e 443, o instalador acrescenta um trecho marcado no fim do Caddyfile dele, com o endereço `album.NOME.hstgr.cloud`, confere que os outros sites ficam idênticos e recarrega sem reiniciar. Se for outro programa, ele para sem alterar nada. Para trocar o código de acesso, acrescente `--novo-codigo` no fim; cada aparelho precisa conectar de novo.

Para remover: no Caddy, apague do Caddyfile o trecho entre as marcas `album-de-estudos`, recarregue e rode `systemctl disable --now album`. No nginx, `systemctl disable --now album && rm /etc/nginx/sites-enabled/album && systemctl reload nginx`.

## Segurança da página

Só roda código deste repositório (Content Security Policy) e só conversa com o seu servidor.

Fontes: Bowlby One e Figtree (SIL Open Font License 1.1). QR code: qrcode-generator, de Kazuhiko Arase (MIT).
