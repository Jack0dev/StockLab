package com.stocklab.infrastructure.repository;

import com.stocklab.domain.model.MlPrediction;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface MlPredictionRepository extends JpaRepository<MlPrediction, Long> {
    List<MlPrediction> findTop50ByOrderByPredictedAtDesc();
    List<MlPrediction> findByPredictedAtBefore(LocalDateTime cutoff);
}
