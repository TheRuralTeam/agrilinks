# Agente de análise de publicações — decisão técnica inicial

## Objectivo

Criar um agente que faça pré-análise das publicações agrícolas (imagens e dados estruturados), detecte conteúdo incompatível ou insuficiente e recomende uma decisão. O agente não publica nem rejeita definitivamente produtos até existir um modelo validado com dados representativos do catálogo AgriLink.

## Fluxo actual identificado

`PublishProduct.tsx`:
- aceita JPG, PNG e WEBP, até 10 MB por imagem e até 10 imagens;
- exige pelo menos 3 imagens;
- envia ficheiros para o bucket `product-photos`;
- cria o produto com estado `pending_approval`;
- chama `verify-product-ficha`, que usa `LOVABLE_API_KEY` e um gateway externo para comparar ficha técnica e produto.

**Atenção ao Storage:** o bucket `product-photos` está configurado com leitura pública no estado actual auditado. Uploads e eliminações são restringidos por políticas à pasta do proprietário, mas URLs públicas não são segredos. A função de pré-análise valida a sessão e o prefixo do proprietário antes de descarregar as imagens. Não assumir que os objectos são privados.

A chamada `verify-product-ficha` não é um classificador visual das fotografias e depende de uma chave de serviço externa. Não deve ser reutilizada como solução gratuita de visão computacional.

## Pré-análise determinística já preparada na branch

Foi acrescentada a Edge Function `product-image-preflight`, chamada depois do upload e antes da inserção do produto:
- confirma a sessão do utilizador e limita a validação à pasta Storage desse utilizador;
- aceita entre 3 e 10 caminhos únicos, com nomes UUID e extensões permitidas;
- descarrega cada ficheiro do bucket público actual e valida assinatura binária, extensão, cabeçalho, dimensões, tamanho máximo de 10 MB e hash SHA-256;
- rejeita ficheiros vazios, assinaturas incompatíveis, dimensões excessivas e duplicados exactos;
- aplica limite de 5 verificações por utilizador em 15 minutos;
- devolve explicitamente `semantic_status: not_evaluated`.

Esta etapa é uma pré-validação estrutural de cabeçalhos e metadados, não um decoder completo, classificador agrícola, detector de conteúdo impróprio, antivírus ou prova de autenticidade. Um ficheiro pode ainda exigir descodificação real e análise semântica numa etapa posterior. Os resultados ainda não são persistidos como evidência de auditoria. O produto continua em `pending_approval`; não há publicação automática.

## Opção open-source a avaliar

- **Runtime:** ONNX Runtime Web (MIT), com execução local no browser para protótipos e pré-visualização. A documentação oficial descreve inferência no dispositivo, privacidade acrescida e redução de custos de serving: https://onnxruntime.ai/docs/tutorials/web/
- **Baseline candidato:** MobileNetV3-Large em ONNX, no repositório Kalray, cuja ficha do modelo declara Apache-2.0 e treino em ImageNet-1k: https://huggingface.co/Kalray/mobilenet-v3-large
- **Variante leve para protótipo:** o mesmo repositório disponibiliza `mobilenetv3-large-q.onnx` (INT8), com 5,78 MB e SHA-256 `e75e70b04253f24ab838a9f079bb68c37053244043f279245ae06a8e10dff4f1`. Fixar o artefacto por hash; não descarregá-lo dinamicamente de `main` em produção.
- **Verificação de licença:** a licença declarada no repositório do modelo não substitui a revisão dos termos e proveniência do dataset, do ficheiro exacto e de quaisquer dependências. Registar o commit e SHA-256 do artefacto antes de o incorporar.
- **Limitação:** o modelo foi treinado em ImageNet-1k, não na taxonomia comercial AgriLink nem em fotografias reais de agricultores angolanos. Serve apenas como baseline técnico; não pode decidir sozinho se um anúncio é comercializável.
- **Alternativa:** modelos de detecção/classificação podem ser avaliados, mas não adoptar Ultralytics YOLO para um produto fechado sem resolver a licença AGPL-3.0 ou obter uma licença comercial compatível.

## Arquitectura recomendada

1. Validar MIME real, tamanho, dimensões, hash e propriedade dos caminhos Storage no backend. O bucket actual é público para leitura; não tratar URLs públicas como segredo nem expor caminhos de utilizadores sem necessidade.
2. Classificar cada imagem separadamente e agregar resultados por publicação; detectar imagens duplicadas e ficheiros inválidos.
3. Combinar a classificação visual com categoria, nome, descrição e unidade comercial.
4. Guardar resultado, versão do modelo, hash da imagem, top-k, score calibrado, regras aplicadas e explicação curta numa tabela de auditoria.
5. Usar estados `needs_review`, `eligible_for_review` e `rejected_for_objective_violation`; não confundir score do modelo com prova.
6. A decisão final de publicar permanece humana até existir conjunto de avaliação local, medição de falsos positivos/negativos e auditoria de segurança.

## Requisitos antes de inferência autoritativa

- **Runtime autoritativo:** inferência no browser pode apoiar a pré-visualização, mas o resultado do cliente não é confiável para alterar o estado de publicação. A decisão precisa de ser recalculada no servidor.
- **Infraestrutura ainda por confirmar:** não foi identificado nesta auditoria um serviço de inferência persistente, nem CPU/RAM/limites de execução disponíveis para hospedar um modelo. Não colocar pesos grandes ou inferência intensiva numa Supabase Edge Function. Confirmar primeiro um worker de servidor de baixo custo, capacidade de armazenamento/cache e concorrência.
- Reunir um conjunto de imagens consentidas e rotuladas para categorias realmente vendidas na AgriLink (frutas, legumes, cereais, tubérculos, pescado e categorias permitidas).
- Medir precisão por classe, matriz de confusão, calibração e desempenho em imagens de baixa qualidade, fundo complexo e múltiplos produtos.
- Baixa confiança, classes fora da taxonomia, desacordo entre imagens ou sinais de manipulação devem encaminhar para revisão humana.

## Decisão

Não integrar ainda um classificador genérico como autoridade de publicação. A próxima fase deve primeiro confirmar a infraestrutura gratuita de inferência e criar um conjunto de avaliação local. MobileNetV3/ImageNet é apenas um baseline de engenharia, nunca uma decisão de publicação. Não activar auto-publicação nem auto-rejeição com base apenas no modelo.
