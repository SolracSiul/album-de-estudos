# Álbum de estudos

Site estático (HTML, CSS e JavaScript puros, sem dependências) para estudar os tópicos que você ainda não domina.

- Adicione um tópico: ele vira uma figurinha.
- Clique na figurinha para escrever a sua explicação. Ao salvar, ela ganha cor.
- Crie grupos com título e arraste as figurinhas para dentro (no celular, segure e arraste).

Tudo o que você escreve fica salvo só no seu navegador (`localStorage`), nada vai para o repositório.

As anotações são cifradas com uma senha de 4 dígitos (PBKDF2 + AES-GCM), criada no primeiro acesso. A senha não é guardada e não pode ser recuperada. Quatro dígitos barram quem pega o seu computador para olhar, mas não alguém técnico que copie os dados do navegador e teste as 10 mil combinações.

A página só carrega arquivos deste repositório (Content Security Policy) e não faz nenhuma chamada para outros sites.

Fontes: Bowlby One e Figtree, ambas sob a licença SIL Open Font License 1.1.
