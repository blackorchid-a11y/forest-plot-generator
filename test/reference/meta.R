suppressPackageStartupMessages({library(metafor); library(jsonlite)})
num <- function(x) as.numeric(x)
bcg <- dat.bcg
zero <- data.frame(tpos = c(0, 5, 2, 0, 12), tn = c(40, 60, 35, 25, 110), cpos = c(3, 9, 0, 0, 20), cn = c(42, 58, 33, 27, 105))
norm <- dat.normand1999
counts <- list(
  bcg = data.frame(e1 = bcg$tpos, n1 = bcg$tpos + bcg$tneg, e2 = bcg$cpos, n2 = bcg$cpos + bcg$cneg),
  zero = setNames(zero, c("e1", "n1", "e2", "n2"))
)
pack <- function(f) {
  ci <- tryCatch(suppressWarnings(confint(f, control = list(tol = 1e-13, maxiter = 1e5, tau2.max = 1e5))$random), error = function(e) NULL)
  pr <- if (f$method %in% c("FE", "EE")) NULL else predict(f)
  list(y = num(f$beta), se = f$se, low = f$ci.lb, high = f$ci.ub, p = f$pval, q = f$QE, qp = f$QEp, tau2 = f$tau2, i2 = f$I2 / 100,
       weights = num(weights(f)), tau2Low = if (is.null(ci)) NULL else ci["tau^2", "ci.lb"], tau2High = if (is.null(ci)) NULL else ci["tau^2", "ci.ub"],
       i2Low = if (is.null(ci)) NULL else ci["I^2(%)", "ci.lb"] / 100, i2High = if (is.null(ci)) NULL else ci["I^2(%)", "ci.ub"] / 100)
}
fits <- function(es) {
  r <- list(fixed = pack(rma(yi, vi, data = es, method = "FE")))
  for (m in c("REML", "DL", "PM")) {
    ctl <- if (m == "REML") list(threshold = 1e-12, maxiter = 1000) else if (m == "PM") list(tol = 1e-12) else list()
    f <- rma(yi, vi, data = es, method = m, control = ctl)
    k <- rma(yi, vi, data = es, method = m, test = "knha", control = ctl)
    one <- pack(f)
    crit <- qt(0.975, f$k - 2)
    one$predLow <- num(f$beta) - crit * sqrt(f$tau2 + f$se^2)
    one$predHigh <- num(f$beta) + crit * sqrt(f$tau2 + f$se^2)
    pk <- predict(k)
    r[[tolower(m)]] <- one
    r[[paste0(tolower(m), "Hk")]] <- list(se = k$se, low = k$ci.lb, high = k$ci.ub, p = k$pval, predLow = pk$pi.lb, predHigh = pk$pi.ub)
  }
  r
}
out <- list(counts = list(), means = list(), subgroup = NULL)
for (name in names(counts)) {
  d <- counts[[name]]
  entry <- list(data = d, measures = list())
  for (m in c("OR", "RR", "RD", "PETO")) {
    # Ratios get 0.5 per cell where one is empty; RD and Peto estimates need no correction.
    raw <- m %in% c("RD", "PETO")
    es <- escalc(measure = m, ai = e1, n1i = n1, ci = e2, n2i = n2, data = d, drop00 = !raw,
                 add = if (raw) 0 else 0.5, to = if (raw) "none" else "only0")
    if (m == "RD") {
      # Estimate uncorrected, variance corrected only where a cell is empty.
      cc <- escalc(measure = "RD", ai = e1, n1i = n1, ci = e2, n2i = n2, data = d, add = 0.5, to = "only0")
      es$vi <- cc$vi
    }
    keep <- is.finite(es$yi) & is.finite(es$vi) & es$vi > 0
    one <- list(y = num(es$yi), v = num(es$vi), fits = fits(es[keep, ]))
    if (m %in% c("OR", "RR", "RD")) {
      mh <- rma.mh(measure = m, ai = e1, n1i = n1, ci = e2, n2i = n2, data = d, add = c(0.5, 0), to = c("only0", "none"), correct = FALSE)
      one$mh <- list(y = num(mh$beta), se = mh$se, low = mh$ci.lb, high = mh$ci.ub, p = mh$pval)
    }
    if (m == "PETO") {
      pe <- rma.peto(ai = e1, n1i = n1, ci = e2, n2i = n2, data = d, add = c(0.5, 0), to = c("only0", "none"))
      one$peto <- list(y = num(pe$beta), se = pe$se, q = pe$QE)
    }
    entry$measures[[m]] <- one
  }
  out$counts[[name]] <- entry
}
md <- data.frame(m1 = norm$m1i, sd1 = norm$sd1i, n1 = norm$n1i, m2 = norm$m2i, sd2 = norm$sd2i, n2 = norm$n2i)
out$means$data <- md
for (m in c("MD", "SMD")) {
  es <- escalc(measure = m, m1i = m1, sd1i = sd1, n1i = n1, m2i = m2, sd2i = sd2, n2i = n2, data = md)
  out$means[[m]] <- list(y = num(es$yi), v = num(es$vi), fits = fits(es))
}
es <- escalc(measure = "RR", ai = tpos, bi = tneg, ci = cpos, di = cneg, data = bcg)
sub <- lapply(split(es, bcg$alloc), function(d) rma(yi, vi, data = d, method = "REML", control = list(threshold = 1e-12, maxiter = 1000)))
ysub <- sapply(sub, function(f) num(f$beta)); sesub <- sapply(sub, function(f) f$se)
test <- rma(ysub, sei = sesub, method = "FE")
out$subgroup <- list(groups = bcg$alloc, y = num(ysub), se = num(sesub), q = test$QE, p = test$QEp)
cat(toJSON(out, auto_unbox = TRUE, digits = I(17), na = "null", null = "null"))
