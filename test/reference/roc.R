# ROC curves: pROC wherever it has the method; the rest is written out from the formulas named.
suppressMessages({library(pROC); library(jsonlite)})
data(aSAH)
sah <- data.frame(outcome = as.integer(aSAH$outcome == "Poor"), s100b = aSAH$s100b, ndka = aSAH$ndka, wfns = as.integer(aSAH$wfns), female = as.integer(aSAH$gender == "Female"))
curve <- function(y, x, direction = "<") roc(y, x, levels = c(0, 1), direction = direction, quiet = TRUE)
num <- function(x) as.numeric(x)

# ----------------------------------------------------------------- one curve
one <- function(y, x, direction = "<") {
  r <- curve(y, x, direction)
  a <- num(auc(r)); n1 <- sum(y == 1); n0 <- sum(y == 0)
  v <- var(r, method = "delong"); se <- sqrt(v)
  z <- qnorm(0.975)
  q1 <- a / (2 - a); q2 <- 2 * a^2 / (1 + a)
  hm <- sqrt((a * (1 - a) + (n1 - 1) * (q1 - a^2) + (n0 - 1) * (q2 - a^2)) / (n1 * n0))
  l <- log(a / (1 - a)); sl <- se / (a * (1 - a))
  best <- function(method) {
    b <- coords(r, "best", best.method = method, ret = c("threshold", "specificity", "sensitivity", "tp", "fp", "fn", "tn"), transpose = FALSE)
    lapply(seq_len(nrow(b)), function(i) as.list(b[i, ]))
  }
  s <- tryCatch(smooth(r, method = "binormal"), error = function(e) NULL)
  list(direction = direction, auc = a, se = se, delong90 = num(ci.auc(r, conf.level = 0.9))[c(1, 3)], delong95 = num(ci.auc(r))[c(1, 3)],
    logit95 = plogis(l + c(-1, 1) * z * sl), hanleySe = hm, p = 2 * pnorm(-abs(a - 0.5) / se), pLogit = 2 * pnorm(-abs(l / sl)),
    se_all = r$sensitivities, sp_all = r$specificities,
    youden = best("youden"), topleft = best("closest.topleft"),
    partial = lapply(list(list(c(1, 0.9), "specificity"), list(c(0.93, 0.61), "specificity"), list(c(1, 0.8), "sensitivity"), list(c(0.55, 0.37), "sensitivity")), function(p) {
      raw <- num(auc(r, partial.auc = p[[1]], partial.auc.focus = p[[2]]))
      ok <- suppressWarnings(num(auc(r, partial.auc = p[[1]], partial.auc.focus = p[[2]], partial.auc.correct = TRUE)))
      list(from = min(p[[1]]), to = max(p[[1]]), axis = p[[2]], raw = raw, corrected = ok) }),
    atSpecificity = lapply(c(0.05, 0.5, 0.8, 0.95), function(sp) list(sp = sp, se = num(coords(r, sp, input = "specificity", ret = "sensitivity", transpose = FALSE)[1, 1]))),
    smooth = if (is.null(s)) NULL else list(auc = num(s$auc), intercept = num(coef(s$model)[1]), slope = num(coef(s$model)[2]),
      at = lapply(c(0.1, 0.5, 0.9), function(sp) list(sp = sp, se = num(coords(s, sp, input = "specificity", ret = "sensitivity", transpose = FALSE)[1, 1]))),
      partial = num(auc(s, partial.auc = c(1, 0.8), partial.auc.correct = TRUE))))
}

# ------------------------------------------------------------------ covariance
rs <- list(curve(sah$outcome, sah$s100b), curve(sah$outcome, sah$ndka), curve(sah$outcome, sah$wfns))
V <- matrix(0, 3, 3)
for (i in 1:3) for (j in 1:3) V[i, j] <- if (i == j) var(rs[[i]], method = "delong") else cov(rs[[i]], rs[[j]], method = "delong", paired = TRUE)
theta <- sapply(rs, function(r) num(auc(r)))
L <- rbind(c(1, -1, 0), c(1, 0, -1))
d <- L %*% theta
chi <- num(t(d) %*% solve(L %*% V %*% t(L)) %*% d)
pairs <- lapply(list(c(1, 2), c(1, 3), c(2, 3)), function(k) {
  t <- roc.test(rs[[k[1]]], rs[[k[2]]], method = "delong", paired = TRUE)
  list(a = k[1] - 1, b = k[2] - 1, z = num(t$statistic), p = t$p.value, ci = num(t$conf.int)) })
women <- sah$female == 1
w <- curve(sah$outcome[women], sah$s100b[women]); m <- curve(sah$outcome[!women], sah$s100b[!women])
u <- roc.test(w, m, method = "delong", paired = FALSE)
# Unpaired curves together: a chi-square test on independent estimates.
g <- cut(seq_len(nrow(sah)), 3, labels = FALSE)
gs <- lapply(1:3, function(i) curve(sah$outcome[g == i], sah$s100b[g == i]))
gt <- sapply(gs, function(r) num(auc(r))); gv <- diag(sapply(gs, function(r) var(r, method = "delong")))
gd <- L %*% gt; gchi <- num(t(gd) %*% solve(L %*% gv %*% t(L)) %*% gd)

# ------------------------------------------------------------------- bootstrap
set.seed(20)
boot <- list(
  band = local({ b <- ci.se(rs[[1]], specificities = c(0.2, 0.5, 0.8, 0.9), boot.n = 20000); list(sp = c(0.2, 0.5, 0.8, 0.9), low = num(b[, 1]), high = num(b[, 3])) }),
  bandLower = local({ b <- ci.se(curve(sah$outcome, -sah$ndka, ">"), specificities = c(0.3, 0.7), boot.n = 20000); list(sp = c(0.3, 0.7), low = num(b[, 1]), high = num(b[, 3])) }),
  partial = local({ r <- roc(sah$outcome, sah$s100b, levels = c(0, 1), direction = "<", partial.auc = c(1, 0.8), partial.auc.correct = TRUE, quiet = TRUE); num(ci.auc(r, method = "bootstrap", boot.n = 20000))[c(1, 3)] }),
  smooth = num(ci.auc(smooth(rs[[1]], method = "binormal"), boot.n = 5000))[c(1, 3)],
  test = local({
    a <- roc(sah$outcome, sah$s100b, levels = c(0, 1), direction = "<", partial.auc = c(1, 0.8), quiet = TRUE)
    b <- roc(sah$outcome, sah$ndka, levels = c(0, 1), direction = "<", partial.auc = c(1, 0.8), quiet = TRUE)
    t <- roc.test(a, b, method = "bootstrap", boot.n = 20000); list(z = num(t$statistic), p = t$p.value) }))

# ------------------------------------------------------- accuracy at a cut-off
accuracy <- function(tp, fp, fn, tn, level, prevalence = NA) {
  z <- qnorm((1 + level) / 2)
  prop <- function(x, n) if (n == 0) NULL else list(value = x / n, wilson = num(suppressWarnings(prop.test(x, n, conf.level = level, correct = FALSE))$conf.int), exact = num(binom.test(x, n, conf.level = level)$conf.int))
  n1 <- tp + fn; n0 <- fp + tn; se <- tp / n1; sp <- tn / n0
  lrp <- se / (1 - sp); lrn <- (1 - se) / sp
  sLrp <- sqrt(1 / tp - 1 / n1 + 1 / fp - 1 / n0); sLrn <- sqrt(1 / fn - 1 / n1 + 1 / tn - 1 / n0); sDor <- sqrt(1 / tp + 1 / fp + 1 / fn + 1 / tn)
  about <- function(x, s) x * exp(c(-1, 1) * z * s)
  out <- list(tp = tp, fp = fp, fn = fn, tn = tn, level = level, sensitivity = prop(tp, n1), specificity = prop(tn, n0), ppv = prop(tp, tp + fp), npv = prop(tn, tn + fn),
    accuracy = prop(tp + tn, n1 + n0), lrPositive = list(value = lrp, ci = about(lrp, sLrp)), lrNegative = list(value = lrn, ci = about(lrn, sLrn)),
    oddsRatio = list(value = tp * tn / (fp * fn), ci = about(tp * tn / (fp * fn), sDor)))
  if (!is.na(prevalence)) {
    # Mercaldo, Lau and Zhou 2007: intervals on the logit scale.
    p <- prevalence; ppv <- se * p / (se * p + (1 - sp) * (1 - p)); npv <- sp * (1 - p) / ((1 - se) * p + sp * (1 - p))
    vp <- (1 - se) / se / n1 + sp / (1 - sp) / n0; vn <- se / (1 - se) / n1 + (1 - sp) / sp / n0
    out$prevalence <- p
    out$ppvAt <- list(value = ppv, ci = plogis(qlogis(ppv) + c(-1, 1) * z * sqrt(vp)))
    out$npvAt <- list(value = npv, ci = plogis(qlogis(npv) + c(-1, 1) * z * sqrt(vn)))
  }
  out
}

# Small awkward samples: ties, a marker that is lower in disease, one value repeated.
small <- list(y = c(0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1), x = c(5, 7, 7, 9, 12, 2, 5, 5, 6, 7, 1))
cat(toJSON(list(sah = sah, s100b = one(sah$outcome, sah$s100b), ndka = one(sah$outcome, sah$ndka), wfns = one(sah$outcome, sah$wfns), smallData = small, small = one(small$y, small$x, ">"),
  covariance = V, overall = list(chi2 = chi, df = 2, p = pchisq(chi, 2, lower.tail = FALSE)), pairs = pairs,
  unpaired = list(t = num(u$statistic), df = num(u$parameter), p = u$p.value),
  groups = list(chi2 = gchi, p = pchisq(gchi, 2, lower.tail = FALSE)), boot = boot,
  accuracy = list(accuracy(33, 11, 8, 61, 0.95, 0.1), accuracy(5, 2, 1, 9, 0.9, 0.5))), auto_unbox = TRUE, digits = I(17), null = "null", na = "null"))
