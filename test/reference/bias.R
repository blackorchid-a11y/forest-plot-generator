# Tests for funnel plot asymmetry and trim-and-fill: metafor, and meta for the
# tests by Harbord and Peters.
suppressPackageStartupMessages({library(metafor); library(meta); library(jsonlite)})
tight <- list(threshold = 1e-12, maxiter = 1000)
counts <- list(
  bcg = with(dat.bcg, data.frame(e1 = tpos, n1 = tpos + tneg, e2 = cpos, n2 = cpos + cneg)),
  magnesium = with(dat.egger2001, data.frame(e1 = ai, n1 = n1i, e2 = ci, n2 = n2i)),
  small = data.frame(e1 = c(3, 0, 12), n1 = c(30, 22, 100), e2 = c(7, 4, 15), n2 = c(28, 25, 98))
)
effects <- list(smoking = with(dat.hackshaw1998, data.frame(y = as.numeric(yi), v = as.numeric(vi))))
set.seed(4)
# Repeated variances, as studies of the same size give.
v <- c(0.04, 0.04, 0.09, 0.09, 0.09, 0.16, 0.25, 0.25, 0.36, 0.49, 0.64, 0.01)
effects$tied <- data.frame(y = round(0.2 + 0.8 * sqrt(v) + rnorm(12, 0, sqrt(v)), 2), v = v)
# Beyond 50 studies the rank test switches to its normal approximation.
v <- round(runif(60, 0.01, 0.9), 3)
effects$many <- data.frame(y = round(-0.3 - 0.5 * sqrt(v) + rnorm(60, 0, sqrt(v + 0.02)), 3), v = v)
for (name in names(counts)) {
  d <- counts[[name]]
  es <- escalc(measure = "OR", ai = e1, n1i = n1, ci = e2, n2i = n2, data = d, add = 0.5, to = "only0")
  effects[[name]] <- data.frame(y = as.numeric(es$yi), v = as.numeric(es$vi))
}

line <- function(fit) {
  s <- coef(summary(fit)); ci <- confint(fit)
  list(bias = s[2, 1], se = s[2, 2], low = ci[2, 1], high = ci[2, 2], statistic = s[2, 3], df = fit$df.residual, p = s[2, 4],
       limit = s[1, 1], limitSe = s[1, 2], limitLow = ci[1, 1], limitHigh = ci[1, 2], limitP = s[1, 4])
}
fill <- function(y, v, method, estimator, side) {
  x <- rma(y, v, method = method, control = if (method == "REML") tight else list())
  t <- tryCatch(suppressWarnings(if (side == "auto") trimfill(x, estimator = estimator) else trimfill(x, estimator = estimator, side = side)),
                error = function(e) NULL)
  # Some combinations never settle; the app has to notice that as well.
  if (is.null(t)) return(list(method = tolower(method), estimator = estimator, side = side, chosen = NA, k0 = NA))
  added <- if (t$k0 > 0) which(t$fill == 1) else integer(0)
  k0 <- t$k0; se.k0 <- t$se.k0; chosen <- t$side
  # trimfill() ends with a fit at the default precision; repeat it tightly.
  t <- rma(t$yi.f, t$vi.f, method = method, control = if (method == "REML") tight else list())
  list(method = tolower(method), estimator = estimator, side = side, chosen = chosen, k0 = k0, se = se.k0, y = as.numeric(t$beta), seBeta = t$se,
       low = t$ci.lb, high = t$ci.ub, p = t$pval, filledY = I(as.numeric(t$yi.f[added])), filledV = I(as.numeric(t$vi.f[added])))
}

out <- list(effects = effects, counts = counts, tests = list(), fills = list())
for (name in names(effects)) {
  d <- effects[[name]]; y <- d$y; v <- d$v; se <- sqrt(v)
  egger <- line(lm(y ~ se, weights = 1 / v))
  check <- regtest(y, v, model = "lm", predictor = "sei")
  stopifnot(abs(check$zval - egger$statistic) < 1e-9, abs(check$est - egger$limit) < 1e-9)
  mixed <- lapply(c("REML", "DL", "PM"), function(m) {
    f <- rma(y, v, mods = ~ se, method = m, control = if (m == "REML") tight else if (m == "PM") list(tol = 1e-13) else list())
    r <- regtest(rma(y, v, method = m, control = if (m == "REML") tight else if (m == "PM") list(tol = 1e-13) else list()))
    list(method = tolower(m), tau2 = f$tau2, bias = f$beta[2], se = f$se[2], low = f$ci.lb[2], high = f$ci.ub[2], statistic = f$zval[2], p = f$pval[2],
         limit = f$beta[1], limitLow = f$ci.lb[1], limitHigh = f$ci.ub[1], limitP = f$pval[1], regtestP = r$pval)
  })
  rank <- suppressWarnings(ranktest(y, v))
  out$tests[[name]] <- list(egger = egger, peese = line(lm(y ~ v, weights = 1 / v)), mixed = mixed, begg = list(tau = as.numeric(rank$tau), p = rank$pval))
  if (nrow(d) > 3) {
    grid <- expand.grid(method = c("FE", "DL", "REML"), estimator = c("L0", "R0"), side = c("auto", "left", "right"), stringsAsFactors = FALSE)
    out$fills[[name]] <- Filter(Negate(is.null), lapply(seq_len(nrow(grid)), function(i) fill(y, v, grid$method[i], grid$estimator[i], grid$side[i])))
  }
}
for (name in names(counts)) {
  d <- counts[[name]]
  m <- metabin(e1, n1, e2, n2, data = d, sm = "OR", method = "Inverse", incr = 0.5, method.tau = "DL")
  for (test in c("Harbord", "Peters")) {
    b <- metabias(m, method.bias = test, k.min = 3)
    out$tests[[name]][[tolower(test)]] <- list(bias = as.numeric(b$estimate[1]), se = as.numeric(b$estimate[2]), statistic = as.numeric(b$statistic), df = b$df,
                                               p = b$p.value, limit = as.numeric(b$intercept))
  }
}
cat(toJSON(out, auto_unbox = TRUE, digits = I(17), na = "null", null = "null"))
