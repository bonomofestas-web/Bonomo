// Dicionario enxuto pt-BR para sugestao/autocorrecao do teclado mobile. Ordem aproximada de frequencia (indice = ranking).
const RAW = `
de a o que e do da em um para é com não uma os no se na por mais as dos como mas foi ao ele das tem à seu sua ou ser quando muito há nos já está eu também só pelo pela até isso ela entre era depois sem mesmo aos ter seus quem nas me esse eles estão você tinha foram essa num nem suas meu às minha têm numa pelos elas havia seja qual será nós tenho lhe deles essas esses pelas este fosse dele tu te vocês vos lhes meus minhas teu tua teus tuas nosso nossa nossos nossas dela delas esta estes estas aquele aquela aqueles aquelas isto aquilo estou está estamos estão estive esteve estivemos estiveram
olá oi bom boa dia tarde noite obrigado obrigada por favor certo combinado perfeito ótimo otimo claro sim tudo bem tranquilo beleza valeu tchau abraço abraços atenciosamente
posso pode podemos podem poderia poderíamos gostaria gostaríamos quero queria queremos quer querem preciso precisa precisamos precisam vou vai vamos vão fazer faz fazemos fazem fiz feito feita
aqui ali lá agora hoje amanhã ontem depois antes ainda sempre nunca talvez então porque porquê pois portanto assim onde aonde quanto quanta quantos quantas qual quais quando como cada outro outra outros outras algum alguma alguns algumas nenhum nenhuma todo toda todos todas
festa festas evento eventos casa casas espaço salão buffet cardápio cardapio decoração decoracao convite convites convidado convidados lista aniversário aniversários casamento casamentos formatura formaturas debutante debutantes quinze anos infantil adulto adultos crianças criança
contrato contratos proposta propostas orçamento orçamentos valor valores preço preços pagamento pagamentos parcela parcelas parcelado parcelada entrada sinal desconto promoção condição condições forma formas cartão pix boleto dinheiro reais real total saldo pendente confirmado confirmada confirmar confirmação
data datas dia dias semana semanas mês meses ano horário horários hora horas manhã sábado domingo segunda terça quarta quinta sexta feriado disponível disponíveis disponibilidade reservar reserva reservado reservada agendar agendado agendada agendamento visita visitar visitamos conhecer conhecemos conheço tour degustação degustar
cliente clientes contato contatos telefone celular whatsapp mensagem mensagens áudio foto fotos vídeo vídeos link arquivo documento documentos cpf endereço rua número bairro cidade
pessoas pessoa quantas quantidade capacidade mesa mesas cadeira cadeiras música banda dj som iluminação bolo doces salgados bebidas bebida refrigerante cerveja drinks fotógrafo filmagem animação recreação brinquedos brinquedo
equipe atendimento atendente vendedor vendedora consultor consultora gerente responsável diretor diretora marketing comercial financeiro pós-venda
lead leads funil etapa etapas tarefa tarefas follow retorno retornar retornamos ligar ligação ligo chamar chamo chamada responder respondo resposta responde enviar envio envie enviado enviada mandar mando mande manda aguardar aguardo aguarde aguardando verificar verifico verificando verifique consultar consulto consultando checar
tenho temos tinha tínhamos teremos terei teria teríamos terá tiver tiverem tivemos
disponho dispõe diga diz disse dizer falar falo fala falamos falei falou conversar conversamos conversei conversa combinar combinamos combinei acordo fechar fecho fechamos fechou fechado fechada fechamento
sobre sob sobre entre contra desde durante perante conforme segundo mediante através dentro fora perto longe junto junto cima baixo frente atrás ao lado
primeiro primeira segundo segunda terceiro terceira último última próximo próxima anterior novo nova novos novas velho velha grande grandes pequeno pequena pequenos pequenas melhor melhores pior piores maior maiores menor menores mesmo mesma mesmos mesmas igual diferente importante possível impossível necessário necessária obrigatório
ficar fico fica ficamos ficam ficou ficaria ficaríamos haver houve haverá havendo ver vejo vê vemos veem vi viu veria visto olhar olho olha olhe achar acho acha achamos achei achou achar pensar penso pensa pensamos pensei pensou saber sei sabe sabemos sabem soube sabia
dar dou dá damos dão deu daria receber recebo recebe recebemos recebi recebeu recebido precisar passar passo passa passamos passou colocar coloco coloca colocamos colocou deixar deixo deixa deixamos deixou levar levo leva levamos levou trazer trago traz trazemos trouxe pedir peço pede pedimos pediu
entender entendo entende entendemos entendi entendeu compreendo explicar explico explica explicamos explicou informar informo informa informamos informou informação informações
obrigatoriamente exatamente realmente certamente infelizmente felizmente rapidamente normalmente geralmente provavelmente atualmente imediatamente principalmente especialmente
sábados domingos feriados fins semana final finais nesse nessa neste nesta nisso nisto naquele naquela dele dela disso disto daquele daquela aquilo comigo contigo conosco convosco
parabéns felicidades sucesso sonho sonhos sonhar especial especiais inesquecível lindo linda lindos lindas incrível maravilhoso maravilhosa tranquila tranquilo animado animada animados animadas
já não tá né pra pro vc tb pq
`;

const seen = new Set<string>();
export const PT_BR_WORDS: string[] = RAW.split(/\s+/)
  .map(w => w.trim().toLowerCase())
  .filter(w => {
    if (!w || seen.has(w)) return false;
    seen.add(w);
    return true;
  });
